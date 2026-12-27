# VM sizes on real clouds

Facts for the game's VM sizes (D105) and the tech tree's VM branch (I-156). Not decisions.

## Azure: families by memory per vCPU

Azure sells VMs in families that keep a fixed ratio of memory to vCPUs, and each family doubles in steps (2, 4, 8, 16... vCPUs). The current generation (v5 for D and E, v2 for F) at 2 to 16 vCPUs:

| Family                                 | Ratio      | 2 vCPU                                                                     | 4 vCPU | 8 vCPU | 16 vCPU | 32 vCPU |
| -------------------------------------- | ---------- | -------------------------------------------------------------------------- | ------ | ------ | ------- | ------- |
| **General purpose** (Dsv5)             | 4 GiB/vCPU | D2s_v5: 8 GiB                                                              | 16 GiB | 32 GiB | 64 GiB  | 128 GiB |
| **Memory optimized** (Esv5)            | 8 GiB/vCPU | E2s_v5: 16 GiB                                                             | 32 GiB | 64 GiB | 128 GiB | 256 GiB |
| **Compute optimized** (Fsv2)           | 2 GiB/vCPU | F2s_v2: 4 GiB                                                              | 8 GiB  | 16 GiB | 32 GiB  | 64 GiB  |
| **Burstable** (B, for small, idle VMs) | varies     | B1s: 1 vCPU, 1 GiB; B1ms: 1 vCPU, 2 GiB; B2s: 2 vCPU, 4 GiB _(unverified)_ |        |        |         |         |

The 2 vCPU sizes are checked on Microsoft's pages; the larger ones follow each family's fixed ratio, as listed on the same pages. Dsv5 and Esv5 have no 1 vCPU size: the smallest is 2 vCPUs. 1 vCPU VMs are burstable (B-series) _(unverified)_. Fsv2 sizes come with a local temporary disk (16 GiB on F2s_v2); the base v5 D and E sizes don't.

Sources: [Dsv5 series](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/dsv5-series), [Esv5 series](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/memory-optimized/esv5-series), [Fsv2 series](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/compute-optimized/fsv2-series).

## What they cost

Azure's pay-as-you-go prices for Linux in East US, from its [Retail Prices API](https://prices.azure.com/api/retail/prices) on 2026-12-27:

| Size   | vCPU | Per hour | Per vCPU and hour | Against general purpose |
| ------ | ---- | -------- | ----------------- | ----------------------- |
| B1ms   | 1    | $0.0207  | $0.0207           | ×0.43 (burstable)       |
| D2s_v5 | 2    | $0.096   | $0.048            | ×1                      |
| D4s_v5 | 4    | $0.192   | $0.048            | ×1                      |
| E2s_v5 | 2    | $0.126   | $0.063            | ×1.31                   |
| E4s_v5 | 4    | $0.252   | $0.063            | ×1.31                   |
| F4s_v2 | 4    | $0.169   | $0.042            | ×0.88                   |

- The price is proportional to the vCPUs within a family.
- A VM is billed while it is allocated, even if its OS is down; only a stopped and deallocated one isn't _(unverified)_.

## Other clouds use the same three ratios _(unverified)_

- **AWS:** `c` (compute, 2 GiB/vCPU), `m` (general, 4 GiB/vCPU), `r` (memory, 8 GiB/vCPU), for example `c7i.large` 2 vCPU / 4 GiB, `m7i.large` 2 / 8, `r7i.large` 2 / 16; `t` is burstable.
- **Google Cloud:** `highcpu` (about 1 GiB/vCPU), `standard` (4 GiB/vCPU), `highmem` (8 GiB/vCPU), for example `n2-standard-2` 2 vCPU / 8 GiB.

## What this means for the game today

The game's sizes (D105: 1/2, 2/4, 4/8, 8/16 GB) are called general purpose, but their ratio, 2 GB per vCPU, is **compute optimized** (Azure F, AWS c). Real general-purpose VMs have twice that memory (4 GiB per vCPU). Since D164 the game follows Azure's three families; its memory optimized line starts at 2 vCPU and its compute optimized line at 4.
