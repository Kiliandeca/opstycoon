# Game Design

Only approved content. Proposals are in [IDEAS.md](IDEAS.md).

## Core loop ([D002](DECISIONS.md))

- The player builds infrastructure by plugging components into each other.
- A real-time simulation runs, and traffic grows over time.
- The player **earns money** from served requests and **pays a cloud bill** for their infrastructure.
- **Incidents** happen, for example a node dies, a traffic spike, or a full disk.
- The player responds by **scaling** or **re-architecting**.
- New things are **unlocked through a tech tree**.

## First step: free sandbox MVP ([D007](DECISIONS.md))

The first version is a sandbox where every component is free to place. There's no economy yet. Money, tech points, reputation and so on are added afterwards, one at a time.

What the MVP contains is not decided yet.

## Traffic ([D019](DECISIONS.md))

Traffic comes from **websites**: each one is an application with a random domain name and a number of users. Its users generate requests (2,000 users ≈ 20 req/s). The player sets each website's users in its card, and can run several websites. Each website has its own app servers, placed from a palette tile of their own; a shared load balancer routes each website's requests to that website's servers ([D021](DECISIONS.md)). Load balancers come in two kinds: layer 7 routes by website as above; layer 4 can't read the website, so it spreads requests over all its backends (a request reaching another website's app server fails) ([D047](DECISIONS.md)). Either kind can sit in front of other load balancers of either kind; a layer 7 one sends every website's requests to a load balancer behind it ([D048](DECISIONS.md)). A website wired to several load balancers spreads its requests across them at random, evenly on average, like DNS round robin; a dead one still gets its share ([D040](DECISIONS.md)). A website's wire is its DNS record: deleting it removes the record at once, but a faded dashed "cached" line keeps carrying a draining share of traffic to the old target until the TTL expires, and a new wire's share ramps up the same way ([D041](DECISIONS.md)). The reason to keep a long TTL is a DNS provider outage: cached clients keep reaching the site until their copy expires, so a short TTL makes the site vanish fast ([D042](DECISIONS.md)). In the sandbox the player starts the outage with a button in the website's card; it lasts 5 minutes of DNS time and ends on its own ([D043](DECISIONS.md)). The TTL is one of 60, 300, 600 or 900 s, real values; DNS timers run 10× faster than the rest of the simulation so the player doesn't wait them out, and a slider in the website's card sets the TTL ([D044](DECISIONS.md), [D045](DECISIONS.md)). Postgres nodes are linked into clusters by dragging the diamond on a node's right side onto another Postgres, which becomes a replica; dashed lines show replication from each cluster's primary to its replicas. Failover is manual: when a primary dies, the player promotes a replica ([D031](DECISIONS.md)). Apps send both reads and writes to the primary; replicas are standbys, and reading from them is a later, deliberate setup ([D046](DECISIONS.md)). Each website's app needs Postgres or MySQL, and uses Redis as an optional cache, as a required data store, or not at all; for now a new website's needs are random, and later scenarios and a story mode will script them. MySQL clusters work like Postgres ones, in MySQL's terms, and an app server can only be wired to what its app uses. Postgres and MySQL share a SQL tile in the palette ([D051](DECISIONS.md)).

## Presentation ([D004](DECISIONS.md))

The component palette is a row of floating rounded tiles at the bottom of the screen. Drag a tile onto the diagram to add a component ([D015](DECISIONS.md)). A tile with several kinds (app server with several websites, load balancer) opens a popup above it on click, and the chosen kind is dragged from the popup. The website tile is called "New website" ([D047](DECISIONS.md)). Clicking a tile (or a popup entry) instead of dragging it shows a short "Drag it onto the diagram" tip, and starting to drag a tile with several kinds opens its popup ([D049](DECISIONS.md)). The "How to play" help is a dismissible card at the top right of the diagram ([D017](DECISIONS.md)). Clicking a component opens a card just right of it with its details and actions, and a broken component has a Repair button right on its node ([D018](DECISIONS.md)). These cards and the help card can be dragged by their header, and a component or VM card can be pinned so it stays open when the selection changes ([D061](DECISIONS.md)).

Each node has separate inputs and outputs per protocol, and the shape and color tell which wires fit ([D023](DECISIONS.md)). Shapes are shared by family, and the color tells the protocol apart inside a family: circle for HTTP, square for data stores (purple Postgres, orange MySQL, red Redis) ([D032](DECISIONS.md)). The shapes are sized to look equally big ([D024](DECISIONS.md)). While a wire is being dragged, the ports that would accept it pulse ([D025](DECISIONS.md)). Wires go into the center of each port shape ([D027](DECISIONS.md)); clicking a wire shows its requests per second and a "Delete link" button ([D026](DECISIONS.md), [D062](DECISIONS.md)).

It looks like an architecture diagram or Grafana: nodes, animated packets flowing along wires, and live metrics panels.

Traffic is shown as **sampled** moving elements, not one per request ([D008](DECISIONS.md)). Served requests disappear quietly; a failed request makes the whole node flash red ([D016](DECISIONS.md)), with a cap so heavy failure still shows separate rings ([D020](DECISIONS.md)). The diagram uses React Flow, with packets drawn on a canvas layer on top ([D010](DECISIONS.md)).

## VMs ([D033](DECISIONS.md))

Components run on VMs, which have events of their own. The diagram is the **logical view**; a toggle switches to an **infrastructure view** showing the VMs and what runs on each. Each VM is a box the player places freely; its components are chips inside it, and dragging a chip onto another box moves the component. Websites run on no VM. The starter world mixes VMs realistically, with both Postgres nodes sharing one ([D039](DECISIONS.md)).

Several components can share a VM from the start, and early on a single VM is encouraged ([D034](DECISIONS.md)). Components are created and wired in the logical view; dropping one opens a host picker to choose an existing VM or a new one ([D035](DECISIONS.md)). The picker's first option, preselected, is "Auto": a random running VM, or a new VM if none is running ([D050](DECISIONS.md)). "New VM" is last; Escape cancels the placement. A component's card can also change its host ([D036](DECISIONS.md)). Moving a component is instant for now ([D037](DECISIONS.md)).

In the infrastructure view the player creates, renames and kills/repairs VMs, drags components between them, and deletes a VM only once it's empty. Killing a VM takes down everything on it ([D038](DECISIONS.md)). The infrastructure view is a working view: the player sees the VMs, acts on them and moves components between them. The rest (events, sizes, Kubernetes) is still proposed in I-118.

## Saves ([D028](DECISIONS.md))

The world autosaves and resumes silently on refresh. Export copies it to the clipboard, keeps a named save in the browser, or downloads a file; Import loads any of these back.

## Data ([D052](DECISIONS.md))

Each website has its own database in one SQL cluster (Postgres or MySQL), copied to that cluster's replicas. It's created on first connection: the first cluster the website's app servers reach becomes its home. It grows with the website's writes. App servers wired to another cluster fail there with the engine's "database does not exist" error, because the data isn't there. A SQL cluster holds **logical databases**, one per website, each with its own size, and several websites can share one cluster ([D053](DECISIONS.md)). A SQL node's card lists its cluster's databases: name, website, size ([D054](DECISIONS.md)). The engine's built-in databases are listed too, greyed out ([D055](DECISIONS.md)). The list is read-only for now ([D056](DECISIONS.md)). A database starts small and grows with writes, 10× faster than real time. Each app has two random traits: a data-size multiplier (data per write) and a write-share multiplier (read-heavy or write-heavy) ([D057](DECISIONS.md)). Start size 8 to 64 MB; 2 KB per write; data-size multiplier ×0.25 to ×4; write share 10% to 60% ([D058](DECISIONS.md)). For now the size is only shown; it has no effect yet ([D059](DECISIONS.md)). Splitting a cluster leaves a full copy of every database on each side; a node joining a cluster takes the cluster's data and loses its own ([D060](DECISIONS.md)).

## Groups ([D063](DECISIONS.md))

The player can group components in the logical view to build abstractions (for example three app servers of one website). A group is only a view: the simulation doesn't know about it, and each member keeps its own wires, VM, state and failures. Only identical components can be grouped: same kind, same settings (for app servers, the same website) and the same wires in and out ([D064](DECISIONS.md)). A wire drawn to or from a group is added to every member, and deleting it removes it from all; it's drawn once with a "×N" label and its popup sums the members' rates ([D065](DECISIONS.md)). A collapsed group is drawn as a stack: the member's card with up to 2 offset cards behind it, a ×N badge and a health dot per member; a back card turns red when some members are down, the front one when all are ([D066](DECISIONS.md)). A chevron or a double-click expands a group in place into a dashed frame with the real members and their own wires; the group's card lists the members with their VM and a Repair button ([D067](DECISIONS.md)). The player creates a group by dragging a node onto an identical one, or by selecting several and clicking Group (Ctrl+G) ([D068](DECISIONS.md)). Dropping a node onto a group joins it; a node with no wires yet adopts the group's wires, while one with different wires is refused ([D069](DECISIONS.md)). Ungroup in the card, or dragging a member out of the expanded frame, takes members out with their wires; a group left with one member dissolves ([D070](DECISIONS.md)). A group has a name from its content (`shop-xyz app`), editable in its card ([D071](DECISIONS.md)). Groups exist only in the logical view; in the infrastructure view each member stays on its own VM ([D072](DECISIONS.md)). Load balancers, Redis and app servers can be grouped; websites can't, and SQL nodes will be grouped through their clusters later ([D073](DECISIONS.md)). Groups don't nest; dropping a group onto an identical one merges them ([D074](DECISIONS.md)). The save keeps groups and whether each is expanded ([D075](DECISIONS.md)). SQL clusters as groups are still proposed in I-129.

## Not decided yet

Everything else: resources beyond money, failure conditions, request types, progression structure, incident list, observability, automation, and more. See [IDEAS.md](IDEAS.md).
