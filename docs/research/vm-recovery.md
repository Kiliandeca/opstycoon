# VM recovery

What clouds do on their own when a VM, or the host under it, fails. From search summaries of the pages below (2026-12-22), not a full read.

- **AWS EC2** tells two failures apart: a **system status check** (the host or its network) and an **instance status check** (the VM's own OS).
  - Automatic recovery acts only on a failed **system** check: it tries to move the instance to other hardware. It's on by default on supported instances ("simplified automatic recovery"), or set up as a CloudWatch alarm action. ([AWS: automatic instance recovery](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-recover.html))
  - For a failed **instance** check, AWS recommends an alarm with the **reboot** action, which the user sets up. ([AWS: alarm actions](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/UsingAlarmActions.html))
- **Azure** calls it service healing, always on. It first reboots the host; if that isn't possible, or the hardware is at fault, it moves the host's VMs to a healthy one. Usually done within **15 minutes**. ([Azure: understand a VM reboot](https://learn.microsoft.com/troubleshoot/azure/virtual-machines/understand-vm-reboot))
- The VM is down meanwhile, and local temporary disks can be lost. ([Azure: service healing](https://azure.microsoft.com/en-us/blog/service-healing-auto-recovery-of-virtual-machines/))
