# FinWise — The Personal Finance Multi-Agent System

FinWise is a true **multi-agent personal finance analyzer and goal-verified budget planner** built for a 12-hour hackathon. Instead of acting as a single-turn Q&A chatbot, FinWise orchestrates specialized **Gemini function-calling agents** over a **shared memory state graph** with an explicit **self-checking Goal Critic loop** that revises budget allocations until your monthly savings target is met.

---

## 1. Problem & Solution

### The Problem
Most people track expenses passively—or ask a generic chatbot to summarize a bank statement—only to miss hidden financial leaks:
- **Messy merchant strings** (`AMZN MKTP US*2K4L`, `SQ *BLUE BOTTLE`) obscure where money actually goes.
- **Silent recurring subscriptions** and overlapping memberships compound into thousands per year.
- **Billing errors & spikes** (like duplicate same-day POS charges or one-off spending spikes) distort monthly averages.
- **Generic budgets fail** because single-pass LLM suggestions often miss the user's actual savings target mathematically or cut essential expenses like rent.

### The FinWise Solution
FinWise decomposes personal finance analysis into a collaborative **multi-agent state graph** backed by deterministic verification tools:
1. **Upload any bank/card CSV** or run immediately on the **built-in 3-month sample dataset** (64 transactions spanning Sep–Nov 2026, complete with recurring subscriptions, a same-day duplicate charge, and an unusual spending spike).
2. **Watch real agentic execution live** via Server-Sent Events (SSE): inspect every node transition, Gemini `FunctionDeclaration` tool call, tool output, shared memory mutation, and self-checking revision pass.
3. **Receive a mathematically verified budget** with exact category caps, subscription cancellation targets, flagged anomaly alerts, and a prioritized 30-day action checklist.

---

## 2. Architecture & How It Works

FinWise implements a stateful directed **Multi-Agent StateGraph** (`src/server/finwise/graph.ts`) with shared memory (`SharedMemorySnapshot`) and deterministic analytical tools (`src/server/finwise/tools.ts`):

```text
  [CSV / Sample Dataset]
           │
           ▼
  ┌─────────────────────────────────────────────────────────┐
  │ 1. Expense Tracking & Categorization Agent              │
  │    Tools: inspect_transaction_batch,                    │
  │           commit_categorized_ledger                     │
  │    -> Writes `expenseProfile` to Shared Memory          │
  └────────────────────────┬────────────────────────────────┘
                           │
                           ▼
  ┌─────────────────────────────────────────────────────────┐
  │ 2. Anomaly & Spending Analysis Agent                    │
  │    Tools: run_statistical_anomaly_scan,                 │
  │           record_anomaly_findings                       │
  │    -> Detects duplicates, spikes & recurring waste      │
  │    -> Writes `riskFlags` to Shared Memory               │
  └────────────────────────┬────────────────────────────────┘
                           │
                           ▼
  ┌─────────────────────────────────────────────────────────┐
  │ 3. Budget Planning & Optimization Agent                 │◄────┐
  │    Tools: calculate_budget_feasibility,                 │     │
  │           propose_monthly_budget                        │     │ Self-Checking
  └────────────────────────┬────────────────────────────────┘     │ Revision Loop
                           │                                      │ (up to 3 passes)
                           ▼                                      │
  ┌─────────────────────────────────────────────────────────┐     │
  │ 4. Goal Critic (Self-Checking Verifier Node)            │─────┘
  │    Checks: projectedSavings >= savingsGoal AND          │  GOAL_MISSED:
  │            essentialFloorPreserved                      │  writes `revisionDirectives`
  └────────────────────────┬────────────────────────────────┘  to Shared Memory
                           │
                      GOAL_MET
                           │
                           ▼
  ┌─────────────────────────────────────────────────────────┐
  │ 5. Executive Insights & Summary Agent                   │
  │    Structured JSON Output (`responseSchema`)            │
  │    -> Executive verdict, top insights & 30-day actions  │
  └─────────────────────────────────────────────────────────┘
```

### How the Self-Checking Loop Works
- **Pass 1**: The Budget Planner Agent proposes a low-friction initial budget that preserves day-to-day lifestyle habits while removing one-off spikes.
- **Goal Critic Audit**: The Goal Critic verifies the exact math (`monthlyIncome - sum(categoryCaps) >= savingsGoal`) and ensures essential living floors (Housing & Utilities) are protected.
- **Automatic Revision**: If the budget misses the savings target (e.g., short by $215/mo), the Critic emits `GOAL_MISSED`, writes concrete `revisionDirectives` (exact shortfall + specific unnecessary subscriptions to cut) into Shared Memory, and routes back to the Budget Planner for **Pass 2**.

---

## 3. Tech Stack

- **LLM & AI SDK**: Google Gemini (`gemini-4-hydrogen`) via the official `@google/genai` TypeScript SDK using **Function Calling** (`FunctionDeclaration`) and **Structured Outputs** (`responseSchema` / `Type`).
- **Agent Orchestration**: Custom typed **Multi-Agent StateGraph** (`src/server/finwise/graph.ts`) with shared graph memory, conditional loop edges, and live SSE trace streaming.
- **Backend**: Node.js + Express (`server.ts`), TypeScript, RFC-4180 CSV Parser (`src/server/finwise/csvParser.ts`), and deterministic statistical anomaly & budget feasibility tools (`src/server/finwise/tools.ts`).
- **Frontend**: React 19, Vite, Tailwind CSS v4, Lucide Icons, custom responsive SVG timeline charts (`SpendingTimelineChart`), live Agent Trace & Shared Memory Inspector (`AgentTracePanel`), filterable ledger (`TransactionsTable`), and Budget Matrix (`BudgetPlanView`).
- **Built-in Dataset**: 64-transaction 3-month personal ledger (`src/shared/sampleDataset.ts`, Sep–Nov 2026) containing:
  - Biweekly payroll inflows (`$4,400/mo`)
  - Fixed housing & utilities (`$1,850/mo` rent + electric + fiber)
  - 7 recurring subscriptions (`Equinox $185/mo`, `Adobe Creative Cloud $59.99/mo`, `Netflix $22.99/mo`, `NYTimes $17/mo`, `Max $16.99/mo`, `Spotify $11.99/mo`, `iCloud+ $9.99/mo`)
  - **Duplicate same-day charge**: Two identical `$84.50` charges at `BISTRO VERVE SAN FRAN` on `2026-10-14`
  - **Unusual spending spike**: `$1,299.00` charge at `APPLE STORE #R042` on `2026-10-22`

---

## 4. Folder Structure

```text
.
├── server.ts                          # Express server + Vite middleware + /api/* routes & SSE stream
├── package.json                       # Dependencies and dev/build/start scripts
├── .env.example                       # Required environment variables (GEMINI_API_KEY)
├── index.html                         # App entry & typography (Plus Jakarta Sans, DM Sans, JetBrains Mono)
├── README.md                          # Project documentation
└── src/
    ├── App.tsx                        # Main workspace shell, sidebar controls, SSE client & Overview
    ├── index.css                      # Tailwind CSS v4 & typography utilities
    ├── shared/
    │   ├── types.ts                   # Shared TypeScript interfaces for graph state, trace & budgets
    │   └── sampleDataset.ts           # Built-in 3-month dataset & CSV exporter
    ├── server/
    │   └── finwise/
    │       ├── csvParser.ts           # Flexible bank statement CSV parser & income inference
    │       ├── tools.ts               # Statistical anomaly detector, category aggregator & feasibility tools
    │       └── graph.ts               # Multi-agent StateGraph orchestrator with Gemini tool loops
    └── components/
        ├── AgentTracePanel.tsx        # Live execution log, tool arguments & Shared Memory JSON viewer
        ├── BudgetPlanView.tsx         # Category allocation table, loop history & JSON export
        ├── SpendingTimelineChart.tsx  # Custom SVG 3-month spend vs. target cap & spike chart
        └── TransactionsTable.tsx      # Searchable, filterable transaction ledger
```

---

## 5. How to Set Up & Run Locally

### Prerequisites
- **Node.js 22+** (or Node 20+ with `tsx`)
- A **Gemini API Key** from Google AI Studio

### Local Setup
1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env` and add your Gemini API key:
   ```bash
   cp .env.example .env
   ```
   Edit `.env`:
   ```env
   GEMINI_API_KEY="your_gemini_api_key_here"
   ```
3. **Start the development server** (runs Express + Vite on port `3000`):
   ```bash
   npm run dev
   ```
4. Open **`http://localhost:3000`** in your browser and click **Run Agent Analysis** (or upload your own CSV with `Date,Description,Amount` columns).

### Production Build Check
```bash
npm run lint
npm run build
```

---

## 6. Deployment Instructions

### Option A: Deploy Full-Stack to Render (Recommended)
1. Push this repository to GitHub.
2. In **Render**, create a new **Web Service** connected to your repository.
3. Configure build & start settings:
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `NODE_ENV=production npx tsx server.ts`
4. Under **Environment Variables**, add:
   - `GEMINI_API_KEY` = your Gemini API key
   - `NODE_ENV` = `production`
5. Deploy! Render automatically binds `process.env.PORT` and serves both the `/api/*` multi-agent endpoints and the compiled React frontend.

### Option B: Deploy Frontend + Server Adapter to Vercel
For Vercel, the Express app in `server.ts` can be exposed as a Vercel Serverless Function (`api/index.ts`) or hosted with the backend on Render and the Vite `dist/` static build on Vercel with `vercel.json` API rewrites pointing `/api/(.*)` to your Render backend URL.

---

## 7. Team Members

- **[Team Member 1 Name]** — Multi-Agent StateGraph & Gemini Function Calling
- **[Team Member 2 Name]** — Anomaly Detection & Budget Optimization Logic
- **[Team Member 3 Name]** — Frontend Dashboard, Live Trace UI & Data Visualization
- **[Team Member 4 Name]** — CSV Ingestion, Testing & Hackathon Pitch
