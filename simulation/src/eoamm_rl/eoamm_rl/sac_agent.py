#!/usr/bin/env python3
"""
sac_agent.py — Soft Actor-Critic (SAC) Agent for EOAMM-SITL.

Implements the SAC algorithm with:
  - Actor network: MLP(256,256,tanh) with reparameterization trick
  - Twin Q-Critic networks (SAC-v2 variant)
  - Automatic entropy temperature tuning
  - Prioritized Experience Replay (PER)

Architecture exactly as specified in Section 10.1.

Reference:
  Haarnoja et al. (2018) — "Soft Actor-Critic: Off-Policy Maximum Entropy
  Deep Reinforcement Learning with a Stochastic Actor"
"""

import logging
from typing import Optional, Tuple

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.distributions import Normal

logger = logging.getLogger(__name__)

# ── Constants ─────────────────────────────────────────────────────────────
LOG_STD_MIN: float = -20.0
LOG_STD_MAX: float =   2.0
EPSILON: float     = 1e-6


# ── Actor Network ─────────────────────────────────────────────────────────

class SACActorNetwork(nn.Module):
    """
    SAC Actor: outputs (action, log_prob, mean) via reparameterization.

    Network: Linear(state_dim→256) → ReLU → Linear(256→256) → ReLU
           → mu_head (action_dim) and log_std_head (action_dim)
    Action is squashed through tanh to bound it to [-1, 1].

    Matches Section 10.1 exactly.
    """

    def __init__(
        self,
        state_dim: int = 26,
        action_dim: int = 8,
        hidden_dims: Tuple[int, ...] = (256, 256),
    ) -> None:
        super().__init__()
        self.state_dim  = state_dim
        self.action_dim = action_dim

        # Shared feature extractor
        layers: list[nn.Module] = []
        in_dim = state_dim
        for h in hidden_dims:
            layers += [nn.Linear(in_dim, h), nn.ReLU()]
            in_dim = h
        self.net = nn.Sequential(*layers)

        self.mu_head      = nn.Linear(in_dim, action_dim)
        self.log_std_head = nn.Linear(in_dim, action_dim)

        self._init_weights()

    def _init_weights(self) -> None:
        """Xavier uniform initialization for all linear layers."""
        for module in self.modules():
            if isinstance(module, nn.Linear):
                nn.init.xavier_uniform_(module.weight)
                nn.init.constant_(module.bias, 0.0)

    def forward(
        self, state: torch.Tensor
    ) -> Tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        """
        Forward pass.

        Args:
            state: (batch, state_dim)

        Returns:
            action:   (batch, action_dim) — tanh-squashed, ∈ [-1, 1]
            log_prob: (batch, 1)          — log π(a|s)
            mean:     (batch, action_dim) — deterministic action (for eval)
        """
        features = self.net(state)
        mu       = self.mu_head(features)
        log_std  = torch.clamp(
            self.log_std_head(features), LOG_STD_MIN, LOG_STD_MAX
        )
        std  = log_std.exp()
        dist = Normal(mu, std)

        # Reparameterization trick
        action_raw = dist.rsample()
        action     = torch.tanh(action_raw)

        # Log-prob with Jacobian correction for tanh squashing
        log_prob = dist.log_prob(action_raw) - torch.log(1.0 - action**2 + EPSILON)
        log_prob = log_prob.sum(dim=-1, keepdim=True)

        return action, log_prob, torch.tanh(mu)


# ── Critic Network (Twin Q) ───────────────────────────────────────────────

class SACCriticNetwork(nn.Module):
    """
    SAC Twin Q-Critic: two independent Q networks to reduce overestimation.

    Q(s,a) ∈ ℝ — predicts expected return for state-action pair.
    Uses minimum of Q1, Q2 for target computation.
    """

    def __init__(
        self,
        state_dim: int = 26,
        action_dim: int = 8,
        hidden_dims: Tuple[int, ...] = (256, 256),
    ) -> None:
        super().__init__()

        def _build_q(in_dim: int, hidden: Tuple[int, ...]) -> nn.Sequential:
            layers: list[nn.Module] = []
            for h in hidden:
                layers += [nn.Linear(in_dim, h), nn.ReLU()]
                in_dim = h
            layers.append(nn.Linear(in_dim, 1))
            return nn.Sequential(*layers)

        input_dim = state_dim + action_dim
        self.Q1 = _build_q(input_dim, hidden_dims)
        self.Q2 = _build_q(input_dim, hidden_dims)

        self._init_weights()

    def _init_weights(self) -> None:
        for module in self.modules():
            if isinstance(module, nn.Linear):
                nn.init.xavier_uniform_(module.weight)
                nn.init.constant_(module.bias, 0.0)

    def forward(
        self, state: torch.Tensor, action: torch.Tensor
    ) -> Tuple[torch.Tensor, torch.Tensor]:
        """
        Forward pass for both Q networks.

        Returns:
            q1: (batch, 1)
            q2: (batch, 1)
        """
        x  = torch.cat([state, action], dim=-1)
        return self.Q1(x), self.Q2(x)


# ── SAC Agent ─────────────────────────────────────────────────────────────

class SACAgent:
    """
    Full Soft Actor-Critic agent with automatic entropy tuning.

    Trains off-policy from a replay buffer.
    Supports GPU (CUDA) with CPU fallback.

    Configuration:
        state_dim:     Dimension of state vector (26 per spec)
        action_dim:    Number of joint torques (8 per spec)
        tau_max:       Maximum torque magnitude (N·m)
        gamma:         Discount factor
        tau_polyak:    Soft update coefficient
        lr_actor:      Actor learning rate
        lr_critic:     Critic learning rate
        lr_alpha:      Entropy temperature learning rate
        target_entropy: Entropy target (-action_dim by default)
    """

    def __init__(
        self,
        state_dim: int    = 26,
        action_dim: int   = 6,
        tau_max: float    = 150.0,
        gamma: float      = 0.99,
        tau_polyak: float = 0.005,
        lr_actor: float   = 3e-4,
        lr_critic: float  = 3e-4,
        lr_alpha: float   = 3e-4,
        target_entropy: Optional[float] = None,
        device: Optional[str] = None,
    ) -> None:
        self.state_dim  = state_dim
        self.action_dim = action_dim
        self.tau_max    = tau_max
        self.gamma      = gamma
        self.tau_polyak = tau_polyak

        # Device
        if device is None:
            self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        else:
            self.device = torch.device(device)

        logger.info("SAC Agent using device: %s", self.device)

        # ── Networks ──────────────────────────────────────────────────────
        self.actor  = SACActorNetwork(state_dim, action_dim).to(self.device)
        self.critic = SACCriticNetwork(state_dim, action_dim).to(self.device)

        # Target critic (soft-updated, not trained directly)
        self.critic_target = SACCriticNetwork(state_dim, action_dim).to(self.device)
        self.critic_target.load_state_dict(self.critic.state_dict())
        for param in self.critic_target.parameters():
            param.requires_grad = False

        # ── Entropy temperature (automatic tuning) ────────────────────────
        self.target_entropy = (
            target_entropy if target_entropy is not None else -float(action_dim)
        )
        self.log_alpha = torch.tensor(
            0.0, dtype=torch.float32, device=self.device, requires_grad=True
        )

        # ── Optimizers ────────────────────────────────────────────────────
        self.actor_opt  = torch.optim.Adam(self.actor.parameters(),  lr=lr_actor)
        self.critic_opt = torch.optim.Adam(self.critic.parameters(), lr=lr_critic)
        self.alpha_opt  = torch.optim.Adam([self.log_alpha],         lr=lr_alpha)

        self.total_steps = 0

    @property
    def alpha(self) -> torch.Tensor:
        """Entropy temperature (positive scalar)."""
        return self.log_alpha.exp()

    @torch.no_grad()
    def select_action(
        self, state: np.ndarray, deterministic: bool = False
    ) -> np.ndarray:
        """
        Select action for a given state.

        Args:
            state: (state_dim,) numpy array
            deterministic: If True, use mean (greedy) action without noise

        Returns:
            Scaled action in [-tau_max, +tau_max]^action_dim
        """
        state_t = torch.FloatTensor(state).unsqueeze(0).to(self.device)
        action, _, mean = self.actor(state_t)

        # Armor Layer 3: PyTorch Sanity Check
        current_action = mean if deterministic else action
        if torch.isnan(current_action).any():
            print("\n[CRITICAL WARNING] Network output NaN detected! Sanitizing to zero...")
            current_action = torch.nan_to_num(current_action, nan=0.0)

        raw = current_action.squeeze(0).cpu().numpy()
        return raw * self.tau_max  # Scale tanh output to torque range

    def update(
        self,
        states: torch.Tensor,
        actions: torch.Tensor,
        rewards: torch.Tensor,
        next_states: torch.Tensor,
        dones: torch.Tensor,
        weights: Optional[torch.Tensor] = None,
    ) -> dict:
        """
        Perform one SAC update step.

        Args:
            states, actions, rewards, next_states, dones: batch tensors
            weights: PER importance sampling weights (None = uniform)

        Returns:
            dict with critic_loss, actor_loss, alpha_loss, alpha_value, entropy
        """
        if weights is None:
            weights = torch.ones(states.shape[0], 1, device=self.device)

        # ── Critic Update ─────────────────────────────────────────────────
        with torch.no_grad():
            # Sample next action and log_prob from current policy
            next_action, next_log_prob, _ = self.actor(next_states)
            # Normalize next_action to match training scale
            next_action_scaled = next_action  # actor outputs in [-1,1]

            q1_target, q2_target = self.critic_target(next_states, next_action_scaled)
            q_target_min         = torch.min(q1_target, q2_target)
            # Bellman target: r + γ(Q_target - α*log π)
            y = rewards + self.gamma * (1.0 - dones) * (
                q_target_min - self.alpha.detach() * next_log_prob
            )

        # Scale actions for critic (normalize by tau_max)
        actions_norm = actions / self.tau_max
        q1, q2 = self.critic(states, actions_norm)

        # PER-weighted MSE
        td_error1 = (q1 - y)
        td_error2 = (q2 - y)
        critic_loss = (weights * (td_error1**2 + td_error2**2)).mean()

        self.critic_opt.zero_grad()
        critic_loss.backward()
        torch.nn.utils.clip_grad_norm_(self.critic.parameters(), max_norm=0.5)
        self.critic_opt.step()

        # ── Actor Update ──────────────────────────────────────────────────
        action_new, log_prob, _ = self.actor(states)
        q1_new, q2_new = self.critic(states, action_new)
        q_min_new = torch.min(q1_new, q2_new)

        actor_loss = (self.alpha.detach() * log_prob - q_min_new).mean()

        self.actor_opt.zero_grad()
        actor_loss.backward()
        torch.nn.utils.clip_grad_norm_(self.actor.parameters(), max_norm=0.5)
        self.actor_opt.step()

        # ── Entropy Temperature Update ────────────────────────────────────
        with torch.no_grad():
            _, log_prob_new, _ = self.actor(states)

        alpha_loss = -(
            self.log_alpha * (log_prob_new + self.target_entropy).detach()
        ).mean()

        self.alpha_opt.zero_grad()
        alpha_loss.backward()
        self.alpha_opt.step()

        # ── Soft Update Target Critic ─────────────────────────────────────
        for param, target_param in zip(
            self.critic.parameters(), self.critic_target.parameters()
        ):
            target_param.data.copy_(
                self.tau_polyak * param.data
                + (1.0 - self.tau_polyak) * target_param.data
            )

        self.total_steps += 1

        # TD errors for PER priority update
        td_errors = (td_error1.abs() + td_error2.abs()) / 2.0

        return {
            "critic_loss":  float(critic_loss.item()),
            "actor_loss":   float(actor_loss.item()),
            "alpha_loss":   float(alpha_loss.item()),
            "alpha_value":  float(self.alpha.item()),
            "entropy":     -float(log_prob_new.mean().item()),
            "td_errors":    td_errors.detach(),
        }

    def save(self, path: str) -> None:
        """Save actor, critic, and optimizer states."""
        torch.save(
            {
                "actor":        self.actor.state_dict(),
                "critic":       self.critic.state_dict(),
                "critic_target": self.critic_target.state_dict(),
                "log_alpha":    self.log_alpha.data,
                "actor_opt":    self.actor_opt.state_dict(),
                "critic_opt":   self.critic_opt.state_dict(),
                "alpha_opt":    self.alpha_opt.state_dict(),
                "total_steps":  self.total_steps,
            },
            path,
        )
        logger.info("SAC checkpoint saved → %s", path)

    def load(self, path: str) -> None:
        """Load checkpoint from disk."""
        checkpoint = torch.load(path, map_location=self.device)
        self.actor.load_state_dict(checkpoint["actor"])
        self.critic.load_state_dict(checkpoint["critic"])
        self.critic_target.load_state_dict(checkpoint["critic_target"])
        self.log_alpha.data = checkpoint["log_alpha"]
        self.actor_opt.load_state_dict(checkpoint["actor_opt"])
        self.critic_opt.load_state_dict(checkpoint["critic_opt"])
        self.alpha_opt.load_state_dict(checkpoint["alpha_opt"])
        self.total_steps = checkpoint["total_steps"]
        logger.info("SAC checkpoint loaded ← %s (step=%d)", path, self.total_steps)
