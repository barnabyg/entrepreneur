# Runway: game design document

Status: draft concept, pre-prototype. "Runway" is a working title.

UI mockups: [Entrepreneur game UI mockup](https://claude.ai/artifact/3DjhrQgX2LoMvH7Acya6WY) (private design canvas: level select, monthly dashboard, launch decision, result reveal, financing offers, post-mortem).

## 1. Pitch

Start a company that makes something new, and try not to run out of money. Each month you decide what to build, what to find out, how to fund it and where to spend your own time. The market is uncertain and luck is real, but the game always shows you which parts of the outcome were your decisions and which were the dice.

The game is meant to be fun first. It teaches what entrepreneurship is actually like through its mechanics, not through text.

## 2. Design pillars

1. **Realistic relationships, abstracted tedium.** Cause and effect follow the real world: cash flow, dilution, unit costs, payment terms and minimum orders behave as they do in real life. Paperwork, waiting and admin are reduced to single, meaningful decisions.
2. **Reward good decisions, not good luck.** Good preparation raises both the expected outcome and the worst case. Bad luck hurts a well-prepared player a little and an unprepared one a lot. See [section 7](#7-uncertainty-model).
3. **The fun is in the presentation.** Charts, diagrams, animated month playback, characters and pop-up events, not tables of text. See [section 9](#9-presentation-and-ui).
4. **Products, not shops.** The player creates and launches new products. Running an existing shop is out of scope: it avoids the most interesting decisions.
5. **Failure is informative.** Every failed run ends in a post-mortem that explains what happened, with numbers, and separates bad luck from bad decisions.

## 3. Platform and format

- Single-player, turn-based, one turn per in-game month.
- Browser game, built in TypeScript with strict mode.
- A run of Level 1 should take roughly 30–60 minutes; replaying is expected and encouraged.

## 4. Core loop

Each month:

1. **Review.** The dashboard shows cash, runway, the cash forecast fan, what the player knows about the market, product stage and the inbox.
2. **Decide.** Set prices and budgets, commission research, place factory orders, hire, respond to events, accept or reject funding, and allocate the founder's hours for the month.
3. **Play out the month.** A short animated sequence (about 10 seconds, skippable): days tick by, the cash line moves, orders and events pop up.
4. **Results.** Big outcomes (a launch, a funding round) get a result reveal that shows where the outcome landed in the forecast. Routine months update the dashboard and the inbox.

Across a run, the product moves through a pipeline. For Level 1: **idea → research → prototype → test batch → launch → scale**. Each stage costs time and cash and reduces uncertainty. Skipping stages is always possible and always tempting, because runway keeps shrinking.

## 5. Structure: levels

Each level is a different kind of business, with its own economics and its own ways to fail. Levels unlock in order.

| Level | Business type               | Distinctive lessons                                                                                         |
| ----- | --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1     | Consumer product (physical) | Stock ties up cash, minimum factory orders, unit costs, retailer margins and payment terms, quality defects |
| 2     | Software                    | Subscriptions, cancellations, near-zero cost per extra customer                                             |
| 3     | Business to business        | Long sales cycles, large contracts, dependence on a few customers                                           |
| 4     | Services                    | People are the product, utilisation, pricing time, burnout                                                  |

Only Level 1 is designed in detail. The others are placeholders whose order and content may change.

### 5.1 Designing for expansion

The engine is split into **shared systems** used by every level, and a **level module** that each level supplies.

Shared systems (section 6): cash and accounting, financing, founder time and energy, team, marketing, events and inbox, the uncertainty model, the forecast and result-reveal UI, and the post-mortem.

A level module supplies:

- **Pipeline stages** and what each one costs, takes and reveals.
- **Hidden market facts** (section 7.1) and their starting ranges.
- **Revenue and cost model**: how a sale turns into cash and when. For Level 1 this is unit cost, shipping, channel margins and payment terms. For Level 2 it would be subscription revenue and cancellation rate.
- **Level-specific decisions** for the launch plan and the dashboard (for Level 1: factory order size, sales channels).
- **Level-specific events** for the event deck.
- **Research options** and which hidden facts each one narrows.
- **Win condition** for the level.
- **Post-mortem analysers** that recognise this level's typical failure patterns.

Shared screens render whatever the level module provides. For example, the dashboard's "What you know about the market" panel lists the active level's hidden facts, and its "Where the price goes" bar shows the level's per-unit or per-customer breakdown.

## 6. Shared systems

### 6.1 Cash and accounting

- Cash is the main tension meter. **Runway** (months until cash hits zero at current spending) is always visible.
- Track profit and cash separately. The game must make it possible, and common, to be profitable on paper and still run out of cash.
- Money moves on real timing: deposits paid up front, retailers paying 30–90 days after delivery, loan repayments monthly.
- The cash chart shows history as a line and the future as a fan of likely outcomes under the current plan.
- The cash chart should feel threatening when it should. It marks the projected **out-of-cash month** with a red line, shades the part of the fan below zero in red, and shows known future bills (tax, loan repayments, stock balances) as cliffs on the chart. The runway figure in the top bar pulses under three months.
- A **monthly cash breakdown** under the cash chart names every pound that entered or left the bank in the month just played: sales, running costs (rent, tools, living costs), the day job, ads, stock deposits and stock balances, research, prototype and tooling, loans received and loan repayments (one line, the monthly payment the bills show, interest included), the crowdfunding fee, VAT, profit tax, grants and investment. It is a waterfall from opening to closing cash, and a strip of every month played lets the player look back. Opening cash plus the month's lines is always exactly the closing cash. Its line names match the bills and the price panel. It is folded by default, behind one line under the chart and tax calendar, so the dashboard fits a laptop screen.

#### 6.1.1 Tax

Tax is a deliberate cash trap: many real start-ups die when their first big tax bill arrives. The game uses one simplified tax system, not any real country's rules, with two taxes:

- **Sales tax (VAT), 20%.** Prices are shown including VAT, so on a £34 sale, £5.67 belongs to the tax office. Below a registration threshold (annual sales of about £85,000) there is no VAT. Crossing it forces registration, and from then on the player either raises prices or loses a sixth of their revenue. VAT collected is paid quarterly, a month after each quarter ends.
- **Profit tax, 25%** of the year's taxable profit. The financial year ends at month 12. The bill is due nine months later, so year 1's tax is due in month 21.
  - **Profit isn't cash.** Stock only counts as a cost when it's sold, so a player who reinvests everything in stock owes tax on profit they no longer have as cash.
  - **Payments on account.** Once a company owes profit tax, it also pays half of next year's expected tax in advance, alongside the first bill. A first bill is therefore about one and a half years' tax at once.
  - **Losses carry forward** and reduce later profit tax, but by at most half of a year's profit, so a profitable year always pays some tax. Early losses aren't wasted, and the post-mortem points this out.
- A **tax calendar** strip under the cash chart shows the next bills as markers, with estimated amounts that firm up as the year goes on. A notification arrives three months before a bill and a full pop-up one month before.
- The game never collects tax silently. If a bill can't be paid, the tax office offers a short payment plan with interest once. Missing that plan ends the run.

### 6.2 Financing

Funding is an early decision, not a late bonus. Starting savings are deliberately too small to reach a first factory order (see section 8.1), so every player must choose how to fund the company before launch. This also stops the "buy every research option" habit: with little cash, each piece of research must earn its place.

Each option has a different cost and changes how the rest of the game plays:

- **Bank loan.** £40,000 over 5 years at 8.5%, decided within the month on the business case. Fixed monthly repayments regardless of results. Early-stage companies need a personal guarantee, so a failure leaves personal debt.
- **Equipment finance.** Wherever tooling is commissioned, the player can finance it instead of paying outright: 20% down now, and a lender pays the rest, repaid monthly at 9% over 36 months. It is secured on the tooling, so there is no personal guarantee and no shares change hands. The lender decides on the spot from the business case, judged as the business would run on the new tooling (the tooled maker's unit cost, not small-batch stock already on the shelf). It says yes when a bank would give the case at least an even chance, and when it says no, it gives the case's main weakness as the reason. One equipment loan per run. It is a way to reach cheap units without equity.
- **Angel or venture investment.** Only after launch: Marta Voss never backs a company without a product on sale, and the founder has to win her over with a pitch judged on traction (below). No repayments, but the player gives up ownership, shares control of big decisions, and takes on the investor's growth expectations: she sets revenue targets with real consequences. Investors have personalities and push the player in their preferred direction.
- **Crowdfunded pre-orders.** Customers pay before the product exists. It's funding and research at once: hitting the target narrows the demand forecast. It also creates a delivery obligation and reputational risk. Before you commit, the campaign dialog shows the chance of hitting each goal, like the grant and bank approval gauges. It is computed from your own estimates of market size and willingness to pay plus the campaign's luck, never from the hidden truth.
- **Bootstrapping.** Keeping a day job lets the founder put in about £1,300 a month (savings then last about nine months instead of five) but halves founder time, so every stage takes roughly twice as long and a rival may get to market first.
- **Friends and family.** £15,000–30,000, lent with no interest, no shares and no repayments while the company is unprofitable: "{Who} will lend you £X. No repayments while you're finding your feet, but once the company turns a profit they'll want it all back." The first time the company is profitable (operating profit above zero, on average, over the last 3 months: `FAMILY_PROFIT_MONTHS`, `isProfitable`), a pop-up in the lender's voice asks for it all back, just as the founder starts to get ahead. There is no "decline". The player pays it all that month, or, only when paying it all would leave less than three months of selling costs in the bank (the business case's buffer, `familySafeFloor`), over 4 months (`FAMILY_REPAY_MONTHS`) in equal instalments that join the bills, the cash forecast and Coming up. An instalment the cash cannot cover fails the run like any other unpaid loan payment. While the money is owed, the cash forecast pays the lump sum the month after each path turns profitable, and a note under the chart says it is due once profitable. Family money never touches ownership. Post-mortem: if the company fails before repaying, it notes whose savings were lost (and what of the instalments was still owed); if the repayment left the bank below that buffer, or was followed by a stockout or the cash running out within 6 months, it says so, with the amount and the month.
- **Grants.** An innovation grant of £50,000 with no equity or repayment, but it takes three months to decide and needs a business case. Only some applications succeed.

**Business cases.** Grants and bank loans need a one-page business case, generated from the player's current estimates: market size, price, unit cost, cash forecast. Approval odds depend on how precise those estimates are, so a plan built on gut feeling is usually rejected. Research therefore pays twice: it improves decisions and it unlocks money. The applicant sees their business case as the lender sees it, with weak assumptions highlighted. Its "cash still needed" budgets the prototype, a first batch at the chosen maker's default order size (one it actually takes) and that size's estimated price, and three months of selling costs.

**Ownership display.** Ownership is a percentage said in words, never converted to pounds. The top bar's second row reads "You own 87% of your company" every month from month 1, at 100% too, so the first drop stands out. When the stake drops (a family stake, Marta's investment, an anti-dilution penalty), the figure counts down, the slice given away flashes on a bar beside it, and the sentence naming whoever took it lights up: "You own 71% of your company. Marta has 29%." "Who owns it" opens the full list of holders, with any equity Marta took for missed targets. Percents are rounded so they add up to 100. The end screen's score breakdown leads with the same sentence.

**Pitching Marta.** There is no random angel offer. In the Funding route, **Pitch Marta** unlocks once the product has been on sale for 3 months (`ANGEL_MIN_SALES_MONTHS`); before that it is locked with the reason ("Marta only backs products that are already selling: 2 more months of sales"). No angel money can arrive before launch by any path. Her answer comes at the end of the month, like the bank's: a pending application shown in Coming up. After a no, the founder waits 6 months (`ANGEL_RETRY_MONTHS`) before pitching again, with at most 2 pitches a run (`ANGEL_MAX_PITCHES`), and one investment a run. Her chance of saying yes comes from **traction**, not research: the 3-month average revenue (against £15,000 a month), revenue growth over the last 3–6 months of sales, the unit margin as a share of the price, and how close the founder's own demand estimate is to what the shop sold online in months it had stock. These are weighted into one score that `approvalChance` turns into a chance with `ANGEL_APPETITE`, whose floor and ceiling are both below the bank's. A shop that has merely launched, flat at £3,000 a month, gets about a 1 in 4 chance; one growing steadily with sound margins, about 3 in 4. Before pitching, the pitch screen shows her chance on the shared gauge and in plain words, each traction number, and her main concern ("Marta wants to see growth: revenue has been flat for 3 months"). A no is a pop-up with her portrait, that reason and the month she will listen again; the post-mortem repeats it. A yes is an offer priced on traction: a pre-money valuation of 1.5× annual revenue at the current run rate (never below £60,000), and she invests 40% of it (£25,000–120,000), so the player knows what the stake costs. The player can still turn it down.

**The angel's growth targets.** Her money commits the founder to three monthly revenue checkpoints, 6, 12 and 18 months after the investment month (fewer if the run ends first: checkpoints after month 36 are dropped). The targets are set relative to the revenue when she invests: 2×, 3× and 4× the 3-month average (`ANGEL_TARGET_MULTIPLES`, rounded to £500), each measured as the average revenue of the three months ending at the checkpoint, so one bad month doesn't decide it. Fixed targets would be trivial for a shop that already earns that much. The offer states the targets before the choice; after accepting, the Funding route shows each checkpoint's progress: the last 3 months' average until the checkpoint's own 3-month window opens, then the revenue that window has banked and what its remaining months (the current one included) need, so the tracker never shows a figure the checkpoint won't judge; and each checkpoint is a pop-up with Marta's portrait that also stops skip-ahead.

- **First miss: pressure.** Marta insists on growth spending: the ad budget cannot go below £2,000 a month (`ANGEL_AD_FLOOR`) for the next 3 months, and the ad control says why. Her floor is spent and charged every month it applies, even with nothing in stock to sell: those ads buy nobody, which is the point. (The player's own ad budget is still paused, and free, while the warehouse is empty.) The cash forecast charges the floor the same way, every month until it is due to end.
- **Second and later misses: down-round dilution.** Her anti-dilution clause moves a flat 5 percentage points of the company from the founder to her (`ANGEL_PENALTY_POINTS`; 71% becomes 66%, then 61%, never below 0), and the offer, the miss notice and the news feed all state that same 5%. It is noted in the news feed and the ownership breakdown.
- **Meeting a target** after a miss lifts any active ad floor.

If the player missed targets, the post-mortem names the equity lost and the extra ad spend the floor forced.

**Her money comes back first.** Marta's shares carry a 1x non-participating liquidation preference: at the end of the run she takes the larger of the money she put in and her stake's share of the company value, never more than the whole value. The founder holds ordinary shares and takes what she leaves (friends and family lend, so they hold no shares). So taking her money and sitting on it no longer pays: a company worth little more than her unspent cash goes mostly back to her. When the preference bites, the score reveal and the post-mortem say so in plain words ("Marta gets her £80,000 back first: investors are repaid before founders when a company is worth little more than its cash."). Balance check, over the same 60 seeds per product: careful play that pitches her whenever she will listen and takes any offer, against careful play that never pitches. On the seeds where her money changes the score at all, declining must score higher on at least a quarter of them, and the mean score from accepting must be at most 1.5× the mean from declining. At the time of writing her money keeps a few more companies alive, but declining scores higher on 41–50% of the seeds where she makes a difference, and the means are within 6% of each other. Without her before launch, the first batch is funded from savings, the day job, family money, the grant, the bank or crowdfunding; those routes were enlarged (family £15,000–30,000, grant £50,000, bank £40,000). The grant is kept well below her old cheque so it doesn't make the early game easy again; careful play wins 26–35% of runs.

Turning down an investor or the bank is a real choice, but when the company then runs out of cash, or cannot pay a tax or VAT bill or plan instalment, and the declined money would have covered the gap (loan repayments included; for a tax failure, the bill on top of the cash in the bank), the post-mortem leads with that decision, naming the amount and the month.

### 6.3 Founder time and energy

- The founder has a fixed number of hours per week to allocate: building, selling, marketing, admin, hiring, rest.
- Energy drains with overwork. Low energy slows decisions, increases mistakes and can force a break.
- Hiring frees founder time but costs cash and takes time to pay off.

### 6.4 Team

- Employees have a role, skill, cost and morale. They have names, portraits and personalities.
- Hires take time to ramp up. Good hires multiply output; bad ones drain cash and morale. People can quit, often at the worst time.

### 6.5 Marketing

- Channels have a cost per customer acquired. That cost is uncertain until tested.
- The key relationship is cost to acquire a customer versus what that customer is worth. Marketing that acquires customers at a loss is a trap the player can fall into.

### 6.6 Events and inbox

- Events come from a weighted deck, partly shared, partly level-specific: supplier price rises, defects, retailer interest, a competitor's move, press coverage, an employee's raise request.
- Many events present a choice with a trade-off (time, cash or risk).
- See section 9.2 for how events are presented.
- **No identical repeats.** Recurring dice events (press, rival price cuts, defects, delays, warehouse damage) have a cooldown of several months and come back in different words each time (a different rival, a different cut, a podcast instead of a blog). Rival cuts of 10%, 15% and 20% come in an order drawn once a run, so the harshest is not always the last. One-off events, such as the supplier price rise, happen once. Defects and warehouse damage have short cooldowns on purpose: a fault you live with, or a warehouse full of stock, keeps costing you.

### 6.7 Mentor

A recurring character (Dev in the mockups) comments on the player's situation, points out risks and reacts to outcomes. The mentor teaches by noticing what matters right now, never by lecturing. Mentor tips should be easy to turn off.

## 7. Uncertainty model

This is the heart of the game. The goal: good decisions should shift the range of outcomes up and make it narrower, so the game is fair without any explicit "punish the unprepared" rule.

### 7.1 Two kinds of uncertainty

1. **Hidden market facts** (unknown to the player, fixed for the run). At the start of a run, the world is generated with hidden values: how many potential customers there are, what they'd pay, what share of ad viewers would buy, what a competitor will do. Research doesn't change these facts. It gives the player estimates, and the estimates get more precise the more is spent on research.
2. **Noise** (unknowable by anyone). Each outcome also has random variation that no research can remove: a viral post, a supplier going bust, a rival's price cut. Players protect themselves from it with cash reserves, backup suppliers and staged roll-outs.

### 7.2 How decisions affect outcomes

For any uncertain outcome (launch sales, campaign results, a hire's performance):

- **The expected value** depends on how well the decision fits the hidden facts. A price close to what people will pay, an audience that matches the product, an order size that matches demand.
- **The spread** comes from two parts: uncertainty about the hidden facts, which research reduces, and noise, which it doesn't.
- A player who researched makes better-fitting decisions and faces a narrower spread, so the worst case improves. A player who guessed might get lucky, but their bad outcomes are far worse.

Example from the mockups (launch sales in the first three months, break-even at 1,600 units):

| Plan                            | Expected | 90% range   | Chance to break even |
| ------------------------------- | -------- | ----------- | -------------------- |
| After a £1,500 test ad campaign | 2,100    | 1,300–2,900 | 85%                  |
| Launched on a guess             | 1,900    | 100–3,700   | 61%                  |

### 7.3 Show the range before, the luck after

- **Before a big decision**, the forecast is drawn as a distribution or a fan chart. Research options show how much they would narrow it.
- **After the outcome**, the result reveal marks where the result landed in the forecast the player saw and states its percentile: "Unlucky: 91 in 100 outcomes were better." It lists what the player did well, what the dice did, and what the same luck would have meant without the research.
- The post-mortem does the same over a whole run, and says plainly when luck was average and the plan was the problem.

### 7.4 Recovering from bad luck

A bad outcome always comes with options: top up the budget, change the channel, cut losses, sell stock slowly. A bad roll becomes a new decision, not a dead end.

### 7.5 Seeds and reproducibility

- Each run has a **world seed** that fixes the hidden facts and all noise.
- Use separate random number streams per system (sales, events, hiring and so on), so changing one decision doesn't reshuffle unrelated luck. Two players with the same seed can then compare decisions on equal terms.
- Reloading a save and repeating a decision gives the same result, so reloading can't be used to fish for better luck.
- The seed is shown on the level select screen and can be shared.

## 8. Level 1: consumer product

The example product in the mockups is the **Sprig herb keeper**, a container that keeps cut herbs fresh for three weeks, from the player company **Sprig Labs**. The level should offer several product ideas to choose from, with different hidden markets.

### 8.1 Economics

- **Starting savings** are £15,000: enough for some research and a first prototype, not enough for a factory order. See section 6.2.
- **Unit cost** from the factory falls with order size, but every order has a **minimum quantity**, typically thousands of units, with part of the cost paid up front as a deposit.
- **Per-unit breakdown** on the player's own web shop: VAT, factory cost, shipping and packing, payment fees, returns, marketing per unit (ads spread over all sales, not just ad-driven ones), profit. The factory cost is one figure everywhere it appears (price panel, warehouse, business case, the helper and upgrade pop-ups, the mentor): the stock you hold, else the stock on its way, else your estimate at the order dialog's default size. The business case, the helper and upgrade pop-ups and the mentor all use the same margin per unit, the breakdown before ads.
- **Sales forecast on the price panel.** At the current price the panel says how many people would buy a month on the player's estimates. Once the stock that can go out this month (stock in hand plus deliveries due, after crowdfunding backers) is fewer than that, it says so and gives the sales that stock allows, as the month sells them. After launch it shows actual sales a month over the last three months beside it, online and in shops separately, and a short reason when online sales differ clearly from the online forecast: the player ran out of stock, or the estimates look optimistic or cautious.
- **Retailers** take a large margin (roughly half the retail price) and pay 30–90 days after delivery. They bring volume and credibility but strain cash flow.
- **Stock** is cash in a warehouse. Unsold stock is the classic way Level 1 companies die.
- **Stock at a glance.** Once the first batch is ordered, the top bar shows a **Stock** stat next to Runway: units on the shelf and how many months of recent sales (the average over the last three months since launch that had stock to sell, so months before launch or with an empty shelf, which sold nothing for want of stock, do not dilute it) the shelf plus orders on the way cover, e.g. `420 · ~1.5 mo`. When the shelf will run dry before the next delivery, only the shelf counts, so the cover never outlasts the stockout. With an empty shelf and nothing landing this month it reads `0 · out of stock`. Before any order it reads "None". It turns orange on the same condition that stops skip ahead (cover under the lead time plus one month and auto-reorder will not order this month), and pulses when the shelf is expected to run dry before the next delivery. Its tooltip lists the shelf units, each order on the way with its arrival month, the sales rate and the expected stockout month. The Warehouse panel shows the same cover figure and stockout month.
- **Quality**: defects found before launch cost time and money to fix; defects found after launch cost reviews, returns and reputation.

### 8.2 Pipeline

The pipeline is shown as a roadmap down the left of the dashboard, with the current stage highlighted and pending applications (grants, loans) shown as small icons beside it. The funding routes fold under the Funding stage. They open by themselves when Funding is the current stage, or while no funding is secured and runway is under six months, so the player sees them before the money runs out.

Above the roadmap, a **Coming up** card lists every pending timed item, grouped by the month it resolves and sorted earliest first: grant and bank decisions, Marta's answer to a pitch, research results, the prototype, the mould or tooling, stock deliveries, the product upgrade, a crowdfunding campaign closing, temporary sales boosts wearing off, tax and VAT bills, family money they have asked for back, each loan's last repayment (family instalments included), and Marta's growth-target checkpoints. An item leaves the list once the month it resolves has been played. Every end time in the game is written the same way, by one shared formatter: "end of month N (in K months)", or "(this month)" for the current one. Everything timed resolves when a month ends, so the absolute month and the relative count always agree.

| Stage         | Typical cost and time                        | Reduces uncertainty about                                       |
| ------------- | -------------------------------------------- | --------------------------------------------------------------- |
| Idea          | Founder time                                 | Nothing yet: the player chooses a product and a target customer |
| Research      | Surveys, desk research                       | Market size, price customers would pay                          |
| Design        | Founder time; choices, not money             | Nothing directly: sets which hidden facts apply (8.2.1)         |
| Prototype     | Several thousand pounds, multiple iterations | Product quality, unit cost for the chosen design                |
| Funding       | Applications take weeks to months            | Nothing: decides how much cash the plan has                     |
| Manufacturing | Tooling, factory order, lead time            | Defects at volume                                               |
| Launch        | Ad spend                                     | Revealed by the result                                          |
| Scale         | Retail, new markets, a second product        | Channel economics                                               |

#### 8.2.1 Design and manufacturing decisions

The product isn't free. Before prototyping, the player makes two choices, each defined per product by the level module:

- **Material.** For Sprig, for example: glass (premium feel, higher price tolerance, fragile), recycled plastic (cheapest, a sustainability angle, lower price tolerance) or ceramic (premium, heavy to ship). Each material shifts the hidden unit cost, defect rate, price customers will pay and shipping cost.
- **Manufacturing method.**
  - **Small-batch or 3D printing:** no tooling, high unit cost, short lead time. Good for test batches.
  - **Injection moulding:** a mould costing around £15,000 up front, then cheap units. Changing the design later means a new mould.
  - **Overseas contract factory:** the lowest unit cost, a three-month lead time, and more risk of quality problems and customs delays.

The true cost, quality, lead time and customs risk of each combination are hidden facts; order minimums are quoted and known. A prototype narrows cost and quality and brings a firm lead-time quote, and each shipment received narrows the customs risk. Only overseas orders can be held at customs or at the port: small batches and moulded parts are made at home, so their cards say "Customs risk: None" and no customs hold or port delay ever touches them (each order remembers its maker, and a hold delays only the orders that cross a border); a second prototype round costs more time and money but can lower the defect rate before the player commits to tooling. The chosen design appears on the dashboard as a spec sheet: material, method, estimated unit cost, defect risk and lead time.

The fixed-versus-variable cost trade-off is the point. The cheapest unit cost needs the most money up front, which collides with the tight starting cash.

#### 8.2.2 After launch: the middle game

Once the shop is selling, the player is offered a few decisions with real trade-offs, each once a run and at most one a month. Each shows its numbers and its uncertainty, and each can be judged well or badly from what the player already knows: their sales rate, their margin, their market estimate and the months left.

- **Product upgrade** (months 12–26, at least three months after launch). Mei Lin can make an improved version for £9,000, ready in two months (four on the day job). Customers will pay more for it: 9 times in 10 between 0% and 14% more, 6% in the middle. When it goes on sale, the first month's buyers give one noisy reading of the rise (about ±5 points, 9 times in 10): the pop-up shows that estimate and its range, never the true figure, and the price estimate moves by the same reading so the two agree. Each unit costs 5% more to make, and the price does not rise by itself. The pop-up shows how many units it takes to pay back at the middle estimate (assuming the price rises by 92% of the extra people would pay, the same share of willingness to pay the careful bot prices at, after VAT, returns and the extra factory cost, all stated in the pop-up), next to the player's sales rate and the months left. Good for a busy shop with time left; a loss for a small shop or late in the level.
- **Hire a helper** (months 14–30, at least four months after launch, only with stock on the shelf and sales in this month and the last). Ravi Mehta would cost £1,900 a month plus £350 of employer National Insurance and pension: £2,250 a month for the rest of the run (the pop-up says plainly he cannot be let go), shown as "Staff wages" in the cash breakdown. He brings 40% more customers who find you without ads. The pop-up shows the extra margin he might bring as a range (it scales with the market-size estimate, so research narrows it) against his cost, and how many extra sales a month he needs to pay his way. Worth it with a big market and a good margin; a drain otherwise.
- **Shop chain** (existing retail offer): more volume at half the price, paid 60 days later.

Quiet months need less clicking:

- **Auto-reorder.** A standing instruction: when stock plus orders on the way cover fewer than N months of recent sales (1–6, default lead time + 1), order the chosen batch again at the end of the month. It only orders when the cash covers the whole batch, deposit and balance, and still leaves the VAT collected so far, every scheduled bill due up to the month the batch lands and a month of running costs (overhead and wages), plus a further month of running costs for each month before the batch lands that the stock on hand and on its way will not cover (those months bring in no sales), so a standing order can never spend the tax office's money. It notes in the feed when it could not.
- **Skip ahead** (to the next decision). Ends months one after another, at most 12, until something needs the player: any full pop-up, any bad news, a demand burst that may need stock or ads (going viral, a blogger feature), a launch result, cash under £10,000, bills due within two months that the cash cannot meet, stock covering less than the lead time plus one month (the last month a reorder still lands in time) unless auto-reorder will order this month, a decision waiting in the inbox, or the last month (always played by hand). It is not available before launch. The news and research results of the skipped months come back as notifications; what does not fit on screen folds into one "N more updates" notification that lists them and opens the news log.

### 8.3 Research options

- Surveys narrow the price estimate.
- Test ad campaigns narrow the share of ad viewers who buy.
- Pre-order pages and crowdfunding give real demand data.
- Desk research narrows market size cheaply but only roughly.

### 8.4 Win and lose conditions

- **Lose**: the company can't pay its bills (cash below zero with no funding available), including a missed tax payment plan. Personal debt from guaranteed loans is shown in the post-mortem.
- **Win**: the company reaches the end of month 36 solvent, having paid its year 2 profit tax (due in month 33). Any profitable run therefore has to survive at least one big tax bill. The score is the founder's share of the company's value at the end, so dilution matters. If Marta invested, her 1x liquidation preference is paid first (§6.2): with V the value, I her investment, m her stake and o the founder's, the score is o × V when m × V ≥ I (she converts, so the profitable case is a plain share), and otherwise (V − min(V, I)) × o / (1 − m). The two agree where m × V = I, so the score never jumps. A short streak of profitable months is not enough on its own. The start screen and the ownership tooltip say how the value is set: 4× the last twelve months' operating profit, with net assets (cash, stock and receivables less loans) only as a floor, so cash in the bank adds nothing to a profitable company's score.

## 9. Presentation and UI

### 9.1 Visual language

- Every key number has a visual form. Text explains the visual, not the reverse.
- Signature chart: the **forecast fan or distribution**, used for every uncertain decision.
- Other standard visuals:
  - cash history and forecast;
  - a stacked bar for where the price goes;
  - the product pipeline;
  - estimate ranges (wide and orange for guesses, narrow and teal for researched facts);
  - ownership bar or pie;
  - a sales funnel;
  - a flow diagram of where the money went.
- Characters (investors, staff, mentor, rivals, bank manager) have portraits and distinct voices. "Marta is unimpressed" beats "investor sentiment −10".

### 9.2 Pop-up tiers

Pop-ups lose impact if overused. Three tiers:

1. **Full pop-up**: big moments only (launch results, funding offers, a key employee quitting, game over). At most one or two per month.
2. **Brief notification**: noteworthy but not urgent (a press mention, a lucky break). Disappears by itself after a few seconds, and at the next month end at the latest.
3. **Inbox item**: everything else, including events that need a reply.

### 9.3 Screens in the mockup

1. Level select, with future levels marked "Coming soon" (they are not built yet), the world seed and a plain statement of how the score works. Each idea card states the founder's hunch honestly at the volumes they can afford: the unit cost in a first small batch (250) before the cost at scale (5,000) with the tooling and minimum order that scale needs, with a small cost-by-batch-size chart (make plus ship) against the price people pay. Being punished for skipping research is intended; being misled by the game's own hint is not.
2. Monthly dashboard.
3. Launch decision, with research options and the forecast distribution.
4. Result reveal.
5. Financing offers.
6. Game over post-mortem.

## 10. Educational goals

Each lesson is taught by a mechanic, not a message:

| Lesson                                          | Taught by                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Cash flow beats profit                          | Separate cash and profit, real payment timing, runway always visible                        |
| Every kind of money has a cost                  | Financing options that change how the game plays                                            |
| Research reduces risk before big commitments    | The uncertainty model and the forecast fan                                                  |
| Luck is real, but so is decision quality        | The luck percentile in result reveals and post-mortems                                      |
| Stock is cash you can't spend                   | Minimum orders, warehouse stock on the dashboard                                            |
| Tax bills arrive late and big                   | VAT threshold, profit tax nine months after year end, payments on account, the tax calendar |
| Cheap units need expensive tooling              | Material and manufacturing method choices                                                   |
| Funders want a credible plan                    | Business cases scored on how precise the estimates are                                      |
| Customer acquisition cost versus customer value | Marketing results and the price breakdown                                                   |
| The founder's time is limited                   | Hours budget and energy                                                                     |
| Hiring is slow, expensive and risky             | Ramp-up time, morale, quitting                                                              |

Real-world figures (margins, interest rates, typical investment terms) should be plausible and broadly correct. Exact accuracy matters less than getting the relationships right.

## 11. Out of scope

- Running an existing shop or franchise.
- Real tax law, legal structures and accounting standards. The game has one simplified tax system (section 6.1.1).
- Real-time play and multiplayer.
- Recreating any existing business game's content or look.

## 12. Open questions

- Score thresholds for the Level 1 win (for example bronze, silver and gold by the founder's share value).
- Difficulty: how harsh the hidden markets are, and whether easier modes raise starting savings.
- Whether other levels keep the 36-month run.
- How many product ideas Level 1 offers, and whether the player can define their own.
- How much the mentor helps by default, and whether it can be turned off entirely.
- Art direction for characters and the month playback animation.
- Save format and versioning (it becomes a compatibility contract once released).
