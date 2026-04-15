#!/usr/bin/env python3
"""
membership_functions.py — Fuzzy set definitions and rule base for EOAMM-SITL.

Implements the exact fuzzy system from Section 10.2 using scikit-fuzzy.
Returns a ready-to-use ControlSystemSimulation with Mamdani inference
and COG (centroid) defuzzification.

Universe of discourse:
  error       ∈ [0, 1]   — normalized tracking error e_norm
  error_rate  ∈ [-1, 1]  — normalized error rate ė_norm
  rl_weight   ∈ [0, 1]   — RL dominance factor α
"""

import numpy as np
import skfuzzy as fuzz
from skfuzzy import control as ctrl


def build_fuzzy_system() -> ctrl.ControlSystemSimulation:
    """
    Build and return the EOAMM fuzzy control system simulation.

    Fuzzy sets:
      error:      {low, medium, high}
      error_rate: {decreasing, stable, increasing}
      rl_weight:  {low, medium, high}

    Rule base (9 rules — Mamdani, COG defuzz):
      1. IF error=LOW  AND error_rate=STABLE     → rl_weight=LOW   (PID dominant)
      2. IF error=LOW  AND error_rate=DECREASING → rl_weight=LOW
      3. IF error=LOW  AND error_rate=INCREASING → rl_weight=MEDIUM (anticipatory)
      4. IF error=MED  AND error_rate=STABLE     → rl_weight=MEDIUM
      5. IF error=HIGH AND error_rate=INCREASING → rl_weight=HIGH  (RL dominant)
      6. IF error=HIGH AND error_rate=STABLE     → rl_weight=HIGH
      7. IF error=HIGH AND error_rate=DECREASING → rl_weight=MEDIUM
      8. IF error=MED  AND error_rate=INCREASING → rl_weight=HIGH
      9. IF error=MED  AND error_rate=DECREASING → rl_weight=LOW

    Returns:
        ctrl.ControlSystemSimulation: ready for .input[...] and .compute()
    """
    # ── Universe of discourse ─────────────────────────────────────────────
    error      = ctrl.Antecedent(np.linspace(0.0, 1.0, 200),  "error")
    error_rate = ctrl.Antecedent(np.linspace(-1.0, 1.0, 200), "error_rate")
    rl_weight  = ctrl.Consequent(np.linspace(0.0, 1.0, 200),  "rl_weight",
                                 defuzzify_method="centroid")  # COG as specified

    # ── Membership functions ─────────────────────────────────────────────
    # Error: three triangular MFs
    error["low"]    = fuzz.trimf(error.universe, [0.0, 0.0,  0.3])
    error["medium"] = fuzz.trimf(error.universe, [0.2, 0.5,  0.8])
    error["high"]   = fuzz.trimf(error.universe, [0.7, 1.0,  1.0])

    # Error rate: three triangular MFs
    error_rate["decreasing"] = fuzz.trimf(error_rate.universe, [-1.0, -1.0,  0.0])
    error_rate["stable"]     = fuzz.trimf(error_rate.universe, [-0.2,  0.0,  0.2])
    error_rate["increasing"] = fuzz.trimf(error_rate.universe, [ 0.0,  1.0,  1.0])

    # RL weight: three triangular MFs
    rl_weight["low"]    = fuzz.trimf(rl_weight.universe, [0.0, 0.0,  0.4])
    rl_weight["medium"] = fuzz.trimf(rl_weight.universe, [0.3, 0.5,  0.7])
    rl_weight["high"]   = fuzz.trimf(rl_weight.universe, [0.6, 1.0,  1.0])

    # ── Rule base (9 rules from Section 4.7) ─────────────────────────────
    rules = [
        # Rule 1: Low error + stable → PID dominant
        ctrl.Rule(error["low"]    & error_rate["stable"],     rl_weight["low"]),

        # Rule 2: Low error + decreasing → still PID dominant (converging)
        ctrl.Rule(error["low"]    & error_rate["decreasing"], rl_weight["low"]),

        # Rule 3: Low error + increasing → anticipatory blend
        ctrl.Rule(error["low"]    & error_rate["increasing"], rl_weight["medium"]),

        # Rule 4: Medium error + stable → balanced blend
        ctrl.Rule(error["medium"] & error_rate["stable"],     rl_weight["medium"]),

        # Rule 5: High error + increasing → RL dominant (fast response needed)
        ctrl.Rule(error["high"]   & error_rate["increasing"], rl_weight["high"]),

        # Rule 6: High error + stable → RL dominant
        ctrl.Rule(error["high"]   & error_rate["stable"],     rl_weight["high"]),

        # Rule 7: High error + decreasing → blended (already recovering)
        ctrl.Rule(error["high"]   & error_rate["decreasing"], rl_weight["medium"]),

        # Rule 8: Medium error + increasing → RL increasing
        ctrl.Rule(error["medium"] & error_rate["increasing"], rl_weight["high"]),

        # Rule 9: Medium error + decreasing → PID taking over
        ctrl.Rule(error["medium"] & error_rate["decreasing"], rl_weight["low"]),
    ]

    # ── Build and return simulator ────────────────────────────────────────
    supervisor_ctrl = ctrl.ControlSystem(rules)
    supervisor_sim  = ctrl.ControlSystemSimulation(supervisor_ctrl)

    return supervisor_sim
