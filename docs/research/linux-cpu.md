# Linux CPU sharing: how processes on one machine share the CPU

Reference notes for modeling CPU capacity (D098): how processes on one VM share its cores, what limits a single process, and how the problem shows up in real monitoring. These are facts about the real system, not game design. Gameplay ideas go in [IDEAS.md](../IDEAS.md).

Confidence: facts without a source link come from general knowledge of Linux (cgroup v2), Kubernetes and the usual cloud VMs. Numbers marked _(unverified)_ should be checked before the game relies on them.

## Processes on a plain VM have no CPU cap

- A process with no cgroup limit can use **every core** of the VM. The scheduler (CFS, replaced by EEVDF since Linux 6.6) shares the CPU fairly between runnable threads, weighted by their `nice` value ([CFS design](https://docs.kernel.org/scheduler/sched-design-CFS.html)).
- So when two programs on one VM (an app and Postgres) both want more CPU than there is, **neither hits a limit of its own**: both get a fair share and both slow down. Their threads wait in the **run queue** for a core.
- How it shows up: CPU at 100% (`top`, `mpstat`), a **load average** above the number of cores, and **CPU pressure** in PSI (`/proc/pressure/cpu`, the share of time some task was runnable but waiting for a CPU, [PSI](https://docs.kernel.org/accounting/psi.html)). A process's own CPU % can look moderate while it's starved: what it lacks shows as waiting, not as usage.
- `top` shows a process's CPU **per core**: 150% means one and a half cores, so on a 2-vCPU VM a process can show up to 200%.

## Limits that do cap a process

- **Single-threaded programs** can't use more than one core, whatever the VM size: Redis's command thread, a Node.js event loop, PgBouncer (see [redis.md](redis.md), [postgres.md](postgres.md)). At 100% of one core they're saturated even if the VM is mostly idle.
- **cgroup CPU limit** (`cpu.max` in cgroup v2: a quota per period, by default 100 ms): a group that used its quota is **throttled** until the next period, even if the machine has idle cores ([cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html)). Counted in `cpu.stat` as `nr_throttled` and `throttled_usec`. Docker's `--cpus` and Kubernetes CPU **limits** set it ([Kubernetes resources](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)). Throttling makes latency spike in bursts, a known Kubernetes pitfall.
- **cgroup CPU weight** (`cpu.weight`, set from a Kubernetes CPU **request**): no cap, only a guaranteed share when the machine is full.

## The VM itself can be starved

- On a shared host, the hypervisor can give a VM's vCPUs less time than they want: **steal time** (`st` in `top`), the noisy neighbor at the host level.
- Burstable instances (AWS T family) earn CPU credits below a baseline and spend them above it; with no credits left they're held to the baseline _(unverified: details differ per family and "unlimited" mode)_.

## Two different "CPU full" situations

| Situation                        | The component's own CPU            | The VM's CPU  | Real signal                     | Real fix                                 |
| -------------------------------- | ---------------------------------- | ------------- | ------------------------------- | ---------------------------------------- |
| The component is at its own cap  | 100% of its cap (1 core, or quota) | can have room | one core pinned, `nr_throttled` | scale out, raise the limit, more threads |
| The VM is full, everyone starves | below what it wants                | 100%          | load average, PSI, run queue    | bigger VM, move a component, scale out   |
