# EOAMM-SITL
**Energy-Optimized Autonomous Mobile Manipulator — Software-in-the-Loop Platform**

A full-stack robotics research sandbox that combines classical Euler-Lagrange control, Soft Actor-Critic (SAC) reinforcement learning, Mamdani fuzzy supervision, and a real-time educational dashboard — all running inside Docker Compose without any physical hardware.

> **Status:** Active development. Simulation and dashboard are operational; control tuning and RL reward shaping are ongoing. Contributions welcome — see [Known Issues](#known-issues).

---

## What it solves

Industrial mobile manipulators face a fundamental trade-off: **maximizing tracking accuracy consumes energy; conserving energy degrades precision.** Solving this in hardware is expensive and slow. EOAMM-SITL lets you design, tune, and validate the full control stack — including the energy-accuracy balance — before touching a physical robot.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│  Gazebo Classic  ·  6-DOF arm + differential-drive base      │
│  Physics at ~500 Hz  ·  joint_states / odom / scan          │
└────────────────────────┬─────────────────────────────────────┘
                         │  ROS 2 Humble  (FastRTPS DDS)
          ┌──────────────┼───────────────┐
          ▼              ▼               ▼
  eoamm_kinematics  eoamm_control   eoamm_rl
  FK · Jacobian     CTC (Eigen3)    SAC / DDPG
  Tracking error    100 Hz C++      PyTorch agent
          │              │               │
          └──────────────┼───────────────┘
                         │  eoamm_fuzzy
                         │  9-rule Mamdani  →  α/β blend
                         │
                         │  rosbridge WebSocket  :9090
                         ▼
┌──────────────────────────────────────────────────────────────┐
│  React Dashboard  ·  Engineer View + Student View            │
│  Three.js / R3F   ·  Live 3D robot pose                      │
│  Recharts         ·  Torque · Error · Energy · Reward        │
│  Claude AI        ·  Log summarizer + Formula explainer      │
└──────────────────────────────────────────────────────────────┘
```

---

## Mathematical foundation

**Manipulator dynamics (Euler-Lagrange)**

$$M(q)\ddot{q} + C(q,\dot{q})\dot{q} + G(q) = \tau$$

**Computed Torque Control (CTC)**

$$\tau_{\text{CTC}} = M(q)\!\left(\ddot{q}_d + K_d\dot{e} + K_p e\right) + C(q,\dot{q})\dot{q} + G(q)$$

**SAC reward function** (energy-accuracy co-optimization)

$$R_t = -\!\left(w_1\|e_t\|^2 + w_2\|\tau_t\|^2 + w_3\|\Delta\tau_t\|^2\right)$$

Weights $w_1$, $w_2$, $w_3$ are adjustable at runtime via the dashboard — changing them immediately alters robot behavior, which is the core educational demonstration.

**Torque blending (fuzzy supervisor)**

$$\tau_{\text{final}} = \beta\cdot\tau_{\text{CTC}} + \alpha\cdot\tau_{\text{RL}} \qquad \alpha+\beta=1$$

The Mamdani fuzzy controller reads tracking error and error rate to compute the $\alpha/\beta$ split — classical control dominates in low-error regimes; the RL agent takes over near singularities and fast dynamic transitions.

**Singularity handling:** Damped Least-Squares pseudo-inverse activates when $\det(JJ^T) < \varepsilon$, preventing kinematic deadlocks without hard resets.

---

## Quick start

### Prerequisites
- Docker Desktop (Compose v2)
- NVIDIA GPU — optional, for RL training
- Anthropic API key — optional, for Claude AI assistant

### Run

```bash
git clone https://github.com/YOUR_USERNAME/eoamm-sitl
cd eoamm-sitl
cp .env.example .env         # add ANTHROPIC_API_KEY if you want the AI assistant
docker compose up
```

| Service | URL |
|---------|-----|
| Dashboard | http://localhost:3000 |
| rosbridge | ws://localhost:9090 |
| Foxglove Studio | connect to ws://localhost:9090 |

### Start RL training (optional)

```bash
docker compose exec eoamm_rl python train.py --algo SAC
```

---

## Known issues

This is a student project in active development. The architecture is solid, but these specific areas still need work. **Pull requests and issue reports are genuinely appreciated.**

| Issue | Status | Where to look |
|-------|--------|---------------|
| **Singularity start state** | Robot spawns at $q=[0,0,0,0,0,0]$, which is a kinematic singularity. A "wake-up" joint command is published at launch to shift the arm before IK takes over — not clean. | `eoamm_gazebo/launch/eoamm_sim.launch.py` |
| **RL torque scaling** | Early training episodes occasionally produce NaN or extreme torques. C++ `std::clamp` protects Gazebo, but proper action-space normalization in the PyTorch agent is still needed. | `eoamm_rl/sac_agent.py` |
| **DDS shared memory under WSL2** | On first `docker compose up`, ROS 2 DDS occasionally exhausts WSL2 shared memory limits, causing 10-second node timeouts. A second `docker compose up` always resolves it. | `docker-compose.yml` → `shm_size` |
| **CTC model accuracy** | Inertia and Coriolis matrices are approximated. The mismatch between model and simulator causes residual steady-state error that the RL agent partially compensates for. | `eoamm_control/src/ctc_controller.cpp` |

---

## Technology stack

| Layer | Technology |
|-------|-----------|
| Simulation | ROS 2 Humble · Gazebo Classic 11 |
| Classical control | C++ · Eigen3 · Computed Torque Control at 100 Hz |
| Reinforcement learning | Python · PyTorch · SAC / DDPG · Prioritized Experience Replay |
| Fuzzy supervision | scikit-fuzzy · Mamdani inference · COG defuzzification |
| Frontend | React 18 · TypeScript · Vite · Zustand · Recharts · Three.js R3F |
| AI assistant | Anthropic Claude (`claude-sonnet-4-20250514`) |
| ROS–browser bridge | roslibjs · rosbridge WebSocket |
| Containerization | Docker Compose · Named Volumes (WSL2-optimized) |

---

## Project structure

```
eoamm-sitl/
├── simulation/src/
│   ├── eoamm_description/     # URDF / xacro robot model
│   ├── eoamm_gazebo/          # World files, launch, controllers
│   ├── eoamm_control/         # C++ CTC node
│   ├── eoamm_rl/              # SAC/DDPG PyTorch agent
│   ├── eoamm_fuzzy/           # Mamdani supervisor
│   ├── eoamm_kinematics/      # FK, Jacobian, energy monitor
│   └── eoamm_interfaces/      # Custom ROS 2 message types
├── frontend/                  # React dashboard
├── scripts/                   # start_all.sh, record_session.sh
├── docker-compose.yml
└── .env.example
```

---

## License

Apache 2.0 — see [LICENSE](LICENSE).