import type { ReactNode } from 'react';

export interface HelpPage {
  readonly title: string;
  readonly items: readonly ReactNode[];
}

/** The pages of "How to play" (D211): how the game works first, then one topic per page. */
export const HELP_PAGES: readonly HelpPage[] = [
  {
    title: 'How the game works',
    items: [
      <>You run the servers behind websites. Their users send requests, which travel along the wires.</>,
      <>Each served request earns money. A failed one earns nothing, and its node flashes red.</>,
      <>
        A website that works well gains users, and so traffic. One that fails loses them, faster. Click it to
        see how many come or go.
      </>,
      <>
        More traffic needs more servers, and every VM (a server you rent) costs money each minute. Grow
        without running out of money.
      </>,
    ],
  },
  {
    title: 'Build',
    items: [
      <>
        Drag components from the bar at the bottom onto the diagram, then pick the VM they run on. Several can
        share one.
      </>,
      <>Wire them by dragging from a right handle to a left handle. Invalid wires are refused.</>,
      <>
        Each website has its own app server tile. Its app needs Postgres or MySQL, and maybe Redis as a cache
        or a data store: click the website to see which.
      </>,
      <>Click a node to inspect it, and to stop it.</>,
      <>Press Delete or Backspace to remove the selection.</>,
    ],
  },
  {
    title: 'Money and upgrades',
    items: [
      <>Served requests earn more when a website is reliable.</>,
      <>
        In debt you can&apos;t add servers. At the debt limit the cloud provider stops some, and with every VM
        stopped, the game is over.
      </>,
      <>The Billing tab shows what each server costs and each website earns.</>,
      <>
        Tech points rise slowly on their own, and faster with more and bigger websites that work reliably.
        Spend them in the Tech tab.
      </>,
    ],
  },
  {
    title: 'When something fails',
    items: [
      <>
        Use Start or Restart on a node that is down: it comes back once it has started, which takes longer for
        heavy software.
      </>,
      <>
        From your third VM on, any VM can fail on its own, about once an hour each. Everything on it is down
        until you reboot it. The Auto reboot upgrade does it for you.
      </>,
      <>Run several app servers behind a load balancer: when one is down, it routes around it.</>,
      <>
        When a database primary is down, queries fail until you click Promote on a replica, faster than
        restarting the primary.
      </>,
    ],
  },
  {
    title: 'Replicas and groups',
    items: [
      <>Spread replicas over several VMs, so that one failure doesn&apos;t take them all down.</>,
      <>
        Hover a Postgres or MySQL node and drag the ◆ on its right onto another of the same engine: that one
        becomes a replica of the cluster.
      </>,
      <>
        Once Groups is unlocked in the Tech tab, drop an app server, load balancer or Redis onto an identical
        one to group them into a stack (or select several and press Ctrl+G). Postgres, MySQL and Elasticsearch
        nodes group the same way, within one cluster.
      </>,
      <>
        A wire to the stack goes to every member; double-click it to see inside. Its + and − add or remove a
        replica.
      </>,
    ],
  },
  {
    title: 'Updates',
    items: [
      <>
        A website&apos;s developers release a new version every few minutes. Update each app server with the
        button on it: a website that falls behind stops gaining users.
      </>,
      <>
        A website that runs mixed versions for more than a minute fails some requests. The Continuous
        deployment upgrade updates its app servers for you.
      </>,
      <>
        Databases, Redis, Elasticsearch and load balancers get bug fixes too, about every 10 minutes. Two
        versions behind, they start to crash, and more often after that.
      </>,
      <>With a database replica, update it first, promote it, then update the old primary.</>,
    ],
  },
];
