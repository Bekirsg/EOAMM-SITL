#!/usr/bin/env python3
"""
ddpg_agent.py — Deep Deterministic Policy Gradient (DDPG) Agent.

Parallel implementation to SAC for comparison benchmarking (Section 5.2).
Uses deterministic policy with OU noise for exploration.

Reference:
  Lillicrap et al. (2016) — "Continuous Control with Deep Reinforcement Learning"
"""

import copy
import logging
from typing import Optional, Tuple

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

logger = logging.getLogger(__name__)


# ── Ornstein-Uhlenbeck Noise ──────────────────────────────────────────────

class OUNoise:
    """
    Ornstein-Uhlenbeck process for temporally correlated exploration noise.

    Parameters:
        action_dim: number of action dimensions
        mu:         mean (typically 0)
        theta:      mean reversion rate
        sigma:      noise scale
    """

    def __init__(
        self,
        action_dim: int,
        mu: float     = 0.0,
        theta: float  = 0.15,
        sigma: float  = 0.2,
    ) -> None:
        self.action_dim = action_dim
        self.mu    = mu
        self.theta = theta
        self.sigma = sigma
        self.state = np.ones(action_dim) * mu
        self.reset()

    def reset(self) -> None:
        """Reset noise state to mean."""
        self.state = np.ones(self.action_dim) * self.mu

    def sample(self) -> np.ndarray:
        """Draw next noise sample."""
        dx = self.theta * (self.mu - self.state) + self.sigma * np.random.randn(self.action_dim)
        self.state += dx
        return self.state.copy()


# ── Actor Network ─────────────────────────────────────────────────────────

class DDPGActorNetwork(nn.Module):
    """
    DDPG deterministic policy network.
    Maps state → action (tanh-bounded deterministic output).
    """

    def __init__(
        self,
        state_dim: int  = 26,
        action_dim: int = 8,
        hidden_dims: Tuple[int, ...] = (256, 256),
    ) -> None:
        super().__init__()
        layers: list[nn.Module] = []
        in_dim = state_dim
        for h in hidden_dims:
            layers += [nn.Linear(in_dim, h), nn.ReLU()]
            in_dim = h
        layers += [nn.Linear(in_dim, action_dim), nn.Tanh()]
        self.net = nn.Sequential(*layers)
        self._init_weights()

    def _init_weights(self) -> None:
        for module in self.modules():
            if isinstance(module, nn.Linear):
                nn.init.xavier_uniform_(module.weight)
                nn.init.constant_(module.bias, 0.0)

    def forward(self, state: torch.Tensor) -> torch.Tensor:
        """Returns deterministic action in [-1, 1]^action_dim."""
        return self.net(state)  # type: ignore[no-any-return]


# ── Critic Network ────────────────────────────────────────────────────────

class DDPGCriticNetwork(nn.Module):
    """
    DDPG Q-network: Q(s, a) → scalar.
    """

    def __init__(
        self,
        state_dim: int  = 26,
        action_dim: int = 8,
        hidden_dims: Tuple[int, ...] = (256, 256),
    ) -> None:
        super().__init__()
        layers: list[nn.Module] = []
        in_dim = state_dim + action_dim
        for h in hidden_dims:
            layers += [nn.Linear(in_dim, h), nn.ReLU()]
            in_dim = h
        layers.append(nn.Linear(in_dim, 1))
        self.net = nn.Sequential(*layers)
        self._init_weights()

    def _init_weights(self) -> None:
        for module in self.modules():
            if isinstance(module, nn.Linear):
                nn.init.xavier_uniform_(module.weight)
                nn.init.constant_(module.bias, 0.0)

    def forward(self, state: torch.Tensor, action: torch.Tensor) -> torch.Tensor:
        """Returns Q-value for (state, action) pair."""
        x = torch.cat([state, action], dim=-1)
        return self.net(x)  # type: ignore[no-any-return]


# ── DDPG Agent ────────────────────────────────────────────────────────────

class DDPGAgent:
    """
    DDPG Agent for comparison with SAC (Section 5.2).

    Uses soft target updates (Polyak averaging) and OU noise for exploration.
    """

    def __init__(
        self,
        state_dim: int    = 26,
        action_dim: int   = 8,
        tau_max: float    = 150.0,
        gamma: float      = 0.99,
        tau_polyak: float = 0.005,
        lr_actor: float   = 1e-4,
        lr_critic: float  = 1e-3,
        noise_sigma: float = 0.1,
        device: Optional[str] = None,
    ) -> None:
        self.state_dim  = state_dim
        self.action_dim = action_dim
        self.tau_max    = tau_max
        self.gamma      = gamma
        self.tau_polyak = tau_polyak

        self.device = torch.device(
            device if device else ("cuda" if torch.cuda.is_available() else "cpu")
        )

        # Networks
        self.actor  = DDPGActorNetwork(state_dim, action_dim).to(self.device)
        self.critic = DDPGCriticNetwork(state_dim, action_dim).to(self.device)

        # Target networks (frozen, soft-updated)
        self.actor_target  = copy.deepcopy(self.actor)
        self.critic_target = copy.deepcopy(self.critic)
        for p in self.actor_target.parameters():
            p.requires_grad = False
        for p in self.critic_target.parameters():
            p.requires_grad = False

        # Optimizers
        self.actor_opt  = torch.optim.Adam(self.actor.parameters(),  lr=lr_actor)
        self.critic_opt = torch.optim.Adam(self.critic.parameters(), lr=lr_critic)

        # Exploration noise
        self.noise = OUNoise(action_dim, sigma=noise_sigma)
        self.total_steps = 0

        logger.info("DDPG Agent initialized on %s", self.device)

    @torch.no_grad()
    def select_action(
        self, state: np.ndarray, noise_scale: float = 1.0
    ) -> np.ndarray:
        """Select action with optional OU noise for exploration."""
        state_t = torch.FloatTensor(state).unsqueeze(0).to(self.device)
        action  = self.actor(state_t).squeeze(0).cpu().numpy()

        # Add exploration noise
        noise  = self.noise.sample() * noise_scale
        action = np.clip(action + noise, -1.0, 1.0)
        return action * self.tau_max

    def update(
        self,
        states: torch.Tensor,
        actions: torch.Tensor,
        rewards: torch.Tensor,
        next_states: torch.Tensor,
        dones: torch.Tensor,
    ) -> dict:
        """One DDPG update step."""
        actions_norm = actions / self.tau_max

        # ── Critic update ─────────────────────────────────────────────────
        with torch.no_grad():
            next_actions = self.actor_target(next_states)
            q_target     = self.critic_target(next_states, next_actions)
            y = rewards + self.gamma * (1.0 - dones) * q_target

        q_current = self.critic(states, actions_norm)
        critic_loss = F.mse_loss(q_current, y)

        self.critic_opt.zero_grad()
        critic_loss.backward()
        torch.nn.utils.clip_grad_norm_(self.critic.parameters(), max_norm=1.0)
        self.critic_opt.step()

        # ── Actor update ──────────────────────────────────────────────────
        actor_loss = -self.critic(states, self.actor(states)).mean()

        self.actor_opt.zero_grad()
        actor_loss.backward()
        torch.nn.utils.clip_grad_norm_(self.actor.parameters(), max_norm=1.0)
        self.actor_opt.step()

        # ── Soft update targets ───────────────────────────────────────────
        for p, tp in zip(self.actor.parameters(), self.actor_target.parameters()):
            tp.data.copy_(self.tau_polyak * p.data + (1 - self.tau_polyak) * tp.data)
        for p, tp in zip(self.critic.parameters(), self.critic_target.parameters()):
            tp.data.copy_(self.tau_polyak * p.data + (1 - self.tau_polyak) * tp.data)

        self.total_steps += 1

        return {
            "critic_loss": float(critic_loss.item()),
            "actor_loss":  float(actor_loss.item()),
        }

    def save(self, path: str) -> None:
        """Save checkpoint."""
        torch.save({
            "actor":        self.actor.state_dict(),
            "critic":       self.critic.state_dict(),
            "total_steps":  self.total_steps,
        }, path)

    def load(self, path: str) -> None:
        """Load checkpoint."""
        ckpt = torch.load(path, map_location=self.device)
        self.actor.load_state_dict(ckpt["actor"])
        self.critic.load_state_dict(ckpt["critic"])
        self.actor_target  = copy.deepcopy(self.actor)
        self.critic_target = copy.deepcopy(self.critic)
        self.total_steps   = ckpt["total_steps"]
