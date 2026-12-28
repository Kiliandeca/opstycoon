# VM recovery

What clouds do on their own when a VM, or the host under it, fails. From search summaries of the pages below (2026-12-22), not a full read.

- **AWS EC2** tells two failures apart: a **system status check** (the host or its network) and an **instance status check** (the VM's own OS).
  - Automatic recovery acts only on a failed **system** check: it tries to move the instance to other hardware. It's on by default on supported instances ("simplified automatic recovery"), or set up as a CloudWatch alarm action. ([AWS: automatic instance recovery](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-recover.html))
  - For a failed **instance** check, AWS recommends an alarm with the **reboot** action, which the user sets up. ([AWS: alarm actions](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/UsingAlarmActions.html))
- **Azure** calls it service healing, always on. It first reboots the host; if that isn't possible, or the hardware is at fault, it moves the host's VMs to a healthy one. Usually done within **15 minutes**. ([Azure: understand a VM reboot](https://learn.microsoft.com/troubleshoot/azure/virtual-machines/understand-vm-reboot))
- The VM is down meanwhile, and local temporary disks can be lost. ([Azure: service healing](https://azure.microsoft.com/en-us/blog/service-healing-auto-recovery-of-virtual-machines/))

## How often VMs fail

From search summaries (2026-12-28), not a full read.

- **Google**, from Jeff Dean's 2009 talk: servers crash **at least twice a year**, with a 2 to 4% failure rate; 1 to 5% of disks die each year. Old numbers, physical servers. ([LADIS 2009 keynote](https://research.cs.cornell.edu/ladis2009/talks/dean-keynote-ladis2009.pdf))
- **Azure** counts VM reboots per VM-year, the **Annual Interruption Rate**. No fleet-wide value found. ([Annual Interruption Rate as a KPI](https://ar5iv.labs.arxiv.org/html/1910.12200)) It also predicts host failures from hardware telemetry, and can live-migrate VMs away first. ([Azure: Project Narya](https://azure.microsoft.com/en-us/blog/advancing-failure-prediction-and-mitigation-introducing-narya/))
- **What clouds promise for a single VM:** AWS **99.5%** ([EC2 SLA](https://aws.amazon.com/ec2-sla/)); Google 99.9% for most families ([Compute Engine SLA](https://cloud.google.com/compute/sla)); Azure 99.9% with premium disks, 99.5% with standard SSDs (read on the [Azure China SLA page](https://azure.cn/en-us/support/sla/virtual-machines), the global one is _(unverified)_).
