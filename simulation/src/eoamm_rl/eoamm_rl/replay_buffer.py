#!/usr/bin/env python3
"""
replay_buffer.py — Prioritized Experience Replay buffer for EOAMM-SITL.

Implements PER with a sum-tree for O(log N) priority updates.
Supports 1M transition capacity as specified.

Reference:
  Schaul et al. (2016) — "Prioritized Experience Replay"
"""

import logging
from typing import NamedTuple, Tuple

import numpy as np
import torch

logger = logging.getLogger(__name__)


# ── Transition ────────────────────────────────────────────────────────────

class Transition(NamedTuple):
    """A single environment transition (s, a, r, s', done)."""
    state:      np.ndarray
    action:     np.ndarray
    reward:     float
    next_state: np.ndarray
    done:       bool


# ── Sum Tree (for PER) ────────────────────────────────────────────────────

class SumTree:
    """
    Binary sum-tree for O(log N) priority access and update.

    Leaf nodes store priorities; internal nodes store sums.
    """

    def __init__(self, capacity: int) -> None:
        self.capacity = capacity
        self.tree     = np.zeros(2 * capacity, dtype=np.float64)
        self.write_ptr  = 0
        self.size     = 0

    def update(self, idx: int, priority: float) -> None:
        """Update priority of leaf at index idx."""
        tree_idx = idx + self.capacity
        self.tree[tree_idx] = priority
        # Propagate up
        while tree_idx > 1:
            tree_idx >>= 1
            self.tree[tree_idx] = self.tree[2 * tree_idx] + self.tree[2 * tree_idx + 1]

    def sample(self, value: float) -> int:
        """Return leaf index for a given cumulative priority value."""
        idx = 1
        while idx < self.capacity:
            left, right = 2 * idx, 2 * idx + 1
            if value <= self.tree[left]:
                idx = left
            else:
                value -= self.tree[left]
                idx = right
        return idx - self.capacity

    @property
    def total(self) -> float:
        """Total sum of all priorities."""
        return float(self.tree[1])

    def max_priority(self) -> float:
        """Maximum leaf priority."""
        leaves = self.tree[self.capacity : self.capacity + self.size]
        return float(np.max(leaves)) if self.size > 0 else 1.0


# ── Prioritized Replay Buffer ─────────────────────────────────────────────

class PrioritizedReplayBuffer:
    """
    Prioritized Experience Replay buffer with 1M capacity.

    Parameters:
        capacity:   Maximum number of transitions stored
        alpha:      PER priority exponent (0=uniform, 1=full priority)
        beta_start: Initial IS correction exponent
        beta_end:   Final IS correction exponent (annealed per step)
        beta_steps: Steps to anneal beta from start → end
        epsilon:    Small constant to prevent zero priorities
    """

    def __init__(
        self,
        capacity: int  = 1_000_000,
        state_dim: int = 26,
        action_dim: int = 8,
        alpha: float   = 0.6,
        beta_start: float = 0.4,
        beta_end: float   = 1.0,
        beta_steps: int   = 1_000_000,
        epsilon: float    = 1e-5,
    ) -> None:
        self.capacity   = capacity
        self.state_dim  = state_dim
        self.action_dim = action_dim
        self.alpha      = alpha
        self.beta_start = beta_start
        self.beta_end   = beta_end
        self.beta_steps = beta_steps
        self.epsilon    = epsilon

        self._tree = SumTree(capacity)
        self._step = 0

        # Pre-allocated arrays for efficiency
        self._states      = np.zeros((capacity, state_dim),  dtype=np.float32)
        self._actions     = np.zeros((capacity, action_dim), dtype=np.float32)
        self._rewards     = np.zeros((capacity,),             dtype=np.float32)
        self._next_states = np.zeros((capacity, state_dim),  dtype=np.float32)
        self._dones       = np.zeros((capacity,),             dtype=np.float32)

        self._write_ptr = 0
        self._size      = 0

        logger.info("PrioritizedReplayBuffer initialized (capacity=%d)", capacity)

    @property
    def size(self) -> int:
        """Number of stored transitions."""
        return self._size

    @property
    def beta(self) -> float:
        """Current IS exponent (annealed toward beta_end)."""
        frac = min(self._step / max(self.beta_steps, 1), 1.0)
        return self.beta_start + frac * (self.beta_end - self.beta_start)

    def add(
        self,
        state: np.ndarray,
        action: np.ndarray,
        reward: float,
        next_state: np.ndarray,
        done: bool,
    ) -> None:
        """Add a transition with maximum priority."""
        idx = self._write_ptr
        self._states[idx]      = state
        self._actions[idx]     = action
        self._rewards[idx]     = reward
        self._next_states[idx] = next_state
        self._dones[idx]       = float(done)

        priority = (self._tree.max_priority() + self.epsilon) ** self.alpha
        self._tree.update(idx, priority)

        self._write_ptr = (self._write_ptr + 1) % self.capacity
        self._size      = min(self._size + 1, self.capacity)

    def sample(
        self, batch_size: int, device: torch.device
    ) -> Tuple[torch.Tensor, ...]:
        """
        Sample a batch with PER priorities.

        Returns:
            states, actions, rewards, next_states, dones, weights, indices
        """
        assert self._size >= batch_size, (
            f"Not enough transitions: {self._size} < {batch_size}"
        )

        indices  = np.zeros(batch_size, dtype=np.int64)
        weights  = np.zeros(batch_size, dtype=np.float32)
        total    = self._tree.total
        segment  = total / batch_size
        min_prob = (self._tree.tree[self._tree.capacity] + self.epsilon) / total
        max_weight = (min_prob * self._size) ** (-self.beta)

        for i in range(batch_size):
            lo = segment * i
            hi = segment * (i + 1)
            value = float(np.random.uniform(lo, hi))
            idx   = self._tree.sample(min(value, total - 1e-9))
            indices[i] = idx
            prob = (self._tree.tree[idx + self._tree.capacity] + self.epsilon) / total
            weight = (prob * self._size) ** (-self.beta)
            weights[i] = weight / max_weight

        self._step += 1

        def _t(arr: np.ndarray) -> torch.Tensor:
            return torch.FloatTensor(arr).to(device)

        return (
            _t(self._states[indices]),
            _t(self._actions[indices]),
            _t(self._rewards[indices]).unsqueeze(1),
            _t(self._next_states[indices]),
            _t(self._dones[indices]).unsqueeze(1),
            _t(weights).unsqueeze(1),
            indices,
        )

    def update_priorities(
        self, indices: np.ndarray, td_errors: torch.Tensor
    ) -> None:
        """Update priorities from TD errors after learning."""
        errors = td_errors.squeeze().cpu().numpy()
        for idx, err in zip(indices, errors):
            priority = (float(np.abs(err)) + self.epsilon) ** self.alpha
            self._tree.update(int(idx), priority)
