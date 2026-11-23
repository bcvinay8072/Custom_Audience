# POC Understanding — Custom Audience Builder Dashboard

## What I Understood

This is a **Staples B2B Custom Audience Generation** system. The current workflow is fully YAML-driven — marketing analysts manually edit `custom_audience_request.yml` to define audiences, which are then processed by `Custom_Audience_Selection.py` running on Databricks against Snowflake. The POC dashboard will put a **user-friendly frontend** on top of this so non-technical users can build audiences visually instead of hand-editing YAML.

---

## Dashboard Layout (from the two images)

The UI is a two-panel layout titled **"Staples File Validation Chatbot"**:

### Left Panel — Target Audience Builder
| Section | What It Does |
|---|---|
| **Smart Audience toggle** | Switch between **Guided Form** (structured dropdowns) and **Conversational Agent** (natural-language input that extracts criteria via AI) |
| **Step 01 – Campaign & Audience Criteria** | Core audience definition (collapsed/expandable) |
| **Step 02 – Edit Optional Fields (Prefilled)** | Dropdowns/inputs for: **Target Region**, **Activation Channel**, **Min Spend**, **Seniority** (multi-select tags) |
| **Upload Seed / Suppression CSV/XLSX** | Drag-and-drop file upload for seed lists or suppression lists |
| **Bottom bar** | Shows selected campaign summary ("Q3 Workplace Refresh · 8 criteria selected · Est. 18,400–22,600 matches"), with **Review Criteria** and **Submit & Build Audience** buttons |

### Right Panel — Status & Analytics
| Section | What It Does |
|---|---|
| **Git Branch & Commit** | Shows the feature branch + commit hash + pushed status |
| **Preview of config.yaml** | Live YAML preview showing the audience config that would be generated |
| **Validation alert** | Config validation errors ("Invalid schema or missing field") with a **Contact Audience Team** button |
| **Databricks Job Status** | Pipeline progress stepper: Validating criteria → Finding matches → Quality assurance → Building audience, with **Revert** / **Continue and push** actions |
| **Audience Analytics** | Dashboard cards: Audiences Generated (42 / 184.2K), Match Rate (76.4%), Quality Score (94/100), plus a bar chart of audiences processed over 30 days |

### Left Sidebar Nav
Icons for: Home, Settings/Gear, Audience (people), Analytics (bar chart), History (clock), Settings (bottom gear), User avatar (AM)

---

## What the YAML Files Tell Me About the Form Fields

### From `custom_audience_request.yml` — Audience Definition Fields

The form needs to support building these **audience types** (each becomes a top-level section):

| Audience Type | Description |
|---|---|
| `new_and_young` | First-time / new buyers of a product category |
| `lapsed` | Bought in an outer window, NOT in an inner window |
| `master_customer` | Explicit list of MASTER_CUSTOMER_NUM IDs |
| `vertical_market` | Firmographic targeting by industry vertical |
| `active_purchasers` | Bought matching products within lookback |
| `eol` | End-of-life SKU buyers |

### Core Fields Per Audience Row
| Field | Type | Notes |
|---|---|---|
| **name** | Text | Audience name (e.g., "New-And-Young-JanSan-Shoppers") |
| **channel** | Select | `SA` (Staples Advantage), `DOTCOM`, `BOTH` |
| **buyer_strategy** | Select | `active`, `lapsed`, `new`, `new_and_young`, `master_customer_list`, `vertical_market`, `lapsed_class_or_dept` |
| **lapsed_window.inner_months** | Number | Recent exclusion window (e.g., 3, 6, 7, 10, 12, 13) |
| **lapsed_window.outer_months** | Number | Historical inclusion window (e.g., 9, 12, 24) |

### Filters (the big one — highly dynamic)
| Filter Key | Input Type | Examples from YAML |
|---|---|---|
| `product_category` | Text/Select | "JanSan and Facility Supplies", "Breakroom" |
| `sku` | Textarea / File upload | Comma-separated SKU list OR `{file: name.txt}` |
| `class` (num) | Text | "516", "515", "518", "205", multi-values: ["557","567","586"] |
| `dept_id` | Text | "50", "51", "52", "72" |
| `brand` | Text/Select | "Kleenex", "Lysol" |
| `brand_exclude` | Multi-select | ["Sharpie", "Expo", "Papermate"] |
| `vendor` | Text | "PROCTER & GAMBLE DISTRIBUTING LLC" |
| `vendor_exclude` | Text | "KIMBERLY CLARK PROFESSIONAL", "RECKITT BENCKISER, LLC" |
| `eco_id` | Toggle | Y/N |
| `master_customer_num` | Textarea / File | Inline IDs or file reference |
| `vertical_market` | Multi-select | Long list of vertical market descriptions |
| `industry` | Text/Select | "FINANCIAL NON BANKING", "CONSUMER" |
| `decision_maker` | Toggle | Y/N |
| `decision_maker_titles` | Multi-text | List of title patterns |
| `decision_maker_areas` | Multi-select | ["Facilities", "Safety"] |

### Flags
| Flag | Type | Options |
|---|---|---|
| `active` | Toggle | Y/N |
| `automatic_refresh` | Toggle | Y/N |
| `refresh_frequency` | Select | daily, weekly, biweekly, monthly, quarterly, yearly |
| `onetime` | Toggle | Y/N |

### Params
| Param | Type | Default |
|---|---|---|
| `lookback_months` | Number | 12 or 24 depending on type |
| `max_emails` | Number | 999 |
| `vendor_exclude_lookback_months` | Number | Falls back to lookback_months |

### File Name Overrides (Optional)
| Field | Type |
|---|---|
| `vendor` | Text |
| `brand` | Text |
| `tactic` | Text |
| `exact` | Text (full filename override) |

---

## From `custom_audience_source.yml` — Configuration & Validation

This file defines:
- **Buyer strategies** and their selection modes — the form should offer these as selectable strategies
- **Parameter defaults** (grain, lookback, lapsed windows)
- **Filter schema** — maps short keys to DB fields (tells us what filters are valid)
- **Validation rules** — product filter required, SKU-vendor cross-checks
- **Product category aliases** — jansan → "JanSan and Facility Supplies"
- **SFTP settings, output format** (SHA-256 hashed emails, CSV)
- **SQL templates** — the actual Snowflake queries (we don't need to render these, but they inform what the system supports)

---

## What We're Building (Frontend Only POC)

> [!IMPORTANT]
> A **React-based single-page dashboard** that:

1. **Mirrors the mockup layout** — two-panel (form left, preview/status right) with sidebar nav
2. **Renders a dynamic form** driven by the YAML schema — audience type selection cascades into the right set of fields, filters, and defaults
3. **Generates a YAML preview** in real-time as the user fills in the form (right panel)
4. **Supports two input modes**: Guided Form + Conversational Agent (AI chat)
5. **Includes file upload** for seed/suppression CSVs and SKU list files
6. **Shows mock status panels**: Databricks job progress stepper, audience analytics cards
7. **Is highly customizable** — component-driven, theme-able, easy to extend with new audience types/filters
8. **Does NOT touch** the existing `.yml` or `.py` files — those are read-only references

### Tech Stack (Proposed)
- **React + TypeScript** with Vite
- **Tailwind CSS** for styling (matches the clean, card-based mockup aesthetic)
- Component library for form elements (dropdowns, multi-selects, file upload, toggles)
- YAML generation via `js-yaml` for the live preview panel

> [!NOTE]
> The backend integration (Snowflake queries, Databricks job submission, Git push, SFTP) is out of scope — we'll wire up the form to produce the correct YAML structure and show mocked status/analytics panels.

---

## Proposed Structural Improvements (UX)

Beyond replicating the mockup pixel-for-pixel, here are changes that would make the tool significantly more usable for a marketing analyst who has zero YAML experience.

---

### 1. Wizard Stepper Instead of a Flat Form

The mockup hints at numbered steps (01, 02) but keeps everything on one scrollable page. With 15+ possible filter fields, flags, params, and file uploads, a flat form gets overwhelming fast.

**Proposed flow — 4 steps:**

```mermaid
flowchart LR
    A["Step 1\nAudience Type\n& Campaign Info"] --> B["Step 2\nFilters\n& Targeting"]
    B --> C["Step 3\nScheduling\n& Flags"]
    C --> D["Step 4\nReview\n& Submit"]
```

| Step | What's Here | Why Separate |
|---|---|---|
| **1 — Type & Campaign** | Audience type picker (card selector, not dropdown), campaign name, channel (SA/DOTCOM/BOTH), buyer strategy. The type selection determines which fields appear in Step 2. | This is the single most important decision — it gates everything else. Making it a full-screen card selector prevents errors. |
| **2 — Filters & Targeting** | Dynamic filter builder — only shows filters relevant to the chosen audience type. Includes lapsed window, lookback months, file uploads (SKU lists, master customer lists, seed/suppression). | This is where 80% of the complexity lives. Isolating it lets us give it breathing room and inline help. |
| **3 — Scheduling & Flags** | Active/inactive toggle, refresh frequency, one-time flag, file name overrides (collapsed by default as "Advanced"). | Most users will accept defaults. Keeping this on its own step means power users can tweak, but it doesn't clutter the main flow. |
| **4 — Review & Submit** | Full YAML preview (editable code editor), summary card of all selections, validation results, estimated match count. Submit / Save Draft / Export YAML buttons. | Gives users a "confirm before you launch" moment, reducing accidental submissions. |

The stepper is **non-linear** — users can click any completed step to jump back. The right-panel YAML preview stays visible throughout all steps, updating live.

---

### 2. Smart Filter Builder (Add/Remove Chips)

Instead of showing all 15 filter fields at once, use an **"Add Filter" pattern**:

- A single **"+ Add Filter"** button opens a categorized dropdown:
  - **Product** → Product Category, Department, Class, SKU, Brand, Eco ID
  - **Customer** → Master Customer Number, Vertical Market, Industry
  - **Exclusions** → Brand Exclude, Vendor Exclude
  - **Decision Maker** → Decision Maker toggle, Titles, Areas
- Each selected filter appears as a **removable card** with the appropriate input (text, multi-select, file upload, number)
- Filters that are **required** for the chosen audience type are pre-added and non-removable (e.g., `vertical_market` is mandatory for the `vertical_market` audience type)
- Filter cards show **inline validation** — e.g., if `sku` + `vendor` are both set, show a warning about cross-validation

This prevents the "wall of empty fields" problem and makes the form feel lightweight even though it supports 15+ filters.

---

### 3. Visual Lapsed Window Selector

The inner/outer month window concept is confusing as two number inputs. Replace with a **visual timeline slider**:

```
Today ←─────────────────────────────────────────→ Past
       │◄── Inner (no purchase) ──►│◄── Outer (had purchase) ──►│
       0 mo                    6 mo                          24 mo
       ████████ EXCLUDED ████████  ░░░░░░░░ INCLUDED ░░░░░░░░░░
```

- A **dual-range slider** on a horizontal timeline (0–36 months)
- The "excluded" zone (inner) is red, the "included" zone (outer minus inner) is green
- Numbers update live as the user drags
- A tooltip explains: *"Customers who bought in the green zone but NOT in the red zone"*

This turns an abstract concept into something visual and instantly understandable.

---

### 4. Audience Type Card Selector with Templates

Instead of a plain dropdown for audience type, show **visual cards** with icons and one-line descriptions:

| Card | Icon | Description |
|---|---|---|
| New & Young Buyers | 🌱 | First-time buyers of a product category |
| Lapsed Purchasers | ⏰ | Bought before, haven't bought recently |
| Active Purchasers | 🛒 | Currently buying matching products |
| Master Customer List | 📋 | Target a specific list of customer IDs |
| Vertical Market | 🏢 | Target by industry / firmographic segment |
| End of Life | 🔚 | Buyers of discontinued SKUs |

Each card, when selected, can offer **pre-built templates** from existing YAML entries:
- *"Start from scratch"* or *"Use a template"*
- Templates: "Canon Ink Lapsed (SA, 6-24mo)", "P&G Warewash Vertical", etc.
- Selecting a template pre-fills all fields — the user just tweaks what's different

This dramatically speeds up the most common workflow: *"I need something like that last Canon audience but for HP."*

---

### 5. Collapsible Advanced Sections

Many fields have smart defaults. Hide them unless the user explicitly wants them:

| Always Visible | Collapsed Under "Advanced" |
|---|---|
| Audience type, name, channel | File name overrides (vendor/brand/tactic/exact) |
| Primary filters (the ones they add) | `max_emails` per customer |
| Lapsed window (if lapsed type) | `vendor_exclude_lookback_months` |
| Active/refresh toggle | SFTP settings preview |
| | Grain (MONTH default) |

The advanced section has a subtle **"Show advanced options (3 overrides available)"** toggle so power users know it's there.

---

### 6. Inline Validation with Contextual Help

Instead of validating only on submit, validate **as the user types**:

- **Name uniqueness** — check against existing audience names in the request YAML and show ⚠️ if duplicate
- **Filter compatibility** — if `sku` + `vendor` are both set, show a note: *"Cross-validation will check that all SKUs belong to this vendor"*
- **Required filter check** — if no product filter is set, show a blocking error (matches `product_filter_required` validation rule)
- **Lapsed window sanity** — inner must be < outer, both must be > 0
- **Channel constraints** — if `new_and_young` buyer strategy is selected, auto-lock channel to `SA` (per `channel_constraint: SA` in source YAML)

Each validation message links to a **"Why?"** tooltip with context from the source YAML comments.

---

### 7. Sticky Right Panel with Tabs

The right panel stays fixed while the left panel scrolls. Organize it into **tabs** instead of stacking everything vertically:

| Tab | Content |
|---|---|
| **YAML Preview** | Live-updating YAML with syntax highlighting (read-only by default, toggle to editable) |
| **Job Status** | Databricks pipeline stepper (mocked for POC) |
| **Analytics** | Audience metrics cards + bar chart (mocked for POC) |
| **History** | List of recent audience builds with status badges |

This keeps the right panel uncluttered — users see only what they need at each moment.

---

### 8. Responsive Sidebar Navigation

The left sidebar from the mockup becomes a **collapsible icon rail**:

| Icon | Label | Route |
|---|---|---|
| 🏠 | Dashboard | Overview / recent audiences |
| ⚙️ | Builder | The main form (this page) |
| 👥 | Audiences | List of all existing audience configs |
| 📊 | Analytics | Full analytics dashboard |
| 🕐 | History | Job run history / audit log |
| ⚙️ | Settings | SFTP config, defaults, team management |

On narrow screens, the sidebar collapses to icons only. The two-panel layout stacks vertically (form → preview).

---

### 9. Draft Auto-Save & Session Persistence

- Form state is saved to `localStorage` on every change
- If the user navigates away or refreshes, they see a **"Resume your draft?"** prompt
- **Named drafts** — users can save multiple in-progress audiences and come back to them
- This is critical because building a complex audience (e.g., Facilities Decision Makers with 25 vertical markets and 30+ title patterns) takes time

---

### 10. Conversational Agent — Smart, Not Just a Shell

For the AI chat mode, rather than a dumb text box, make it:
- Show **suggested prompts** when empty: *"Build an audience for lapsed JanSan buyers"*, *"Target healthcare decision makers in SA"*
- After the user types, show **extracted criteria as editable chips** (like the mockup's second image): "Target Region: United States", "Industry: Education, Technology"
- **"Confirm all filters"** button switches to the guided form with everything pre-filled
- **"Add more criteria"** keeps the chat going
- This bridges the two modes seamlessly — start with conversation, finish with precision in the form

---

## Final Proposed Tech Stack

| Layer | Choice | Rationale |
|---|---|---|
| **Framework** | React 18 + TypeScript | Industry standard, strong typing for complex form state |
| **Build** | Vite | Fast dev server, instant HMR |
| **Styling** | Tailwind CSS + Shadcn/ui | Shadcn gives us polished, accessible components (Select, Slider, Dialog, Tabs, Command palette) that we own and can customize — no heavy library lock-in |
| **Form State** | React Hook Form + Zod | Schema-driven validation that mirrors the YAML validation rules |
| **YAML Preview** | `js-yaml` + `react-simple-code-editor` with Prism.js | Lightweight syntax-highlighted code block, toggleable to editable |
| **Charts** | Recharts | Lightweight, composable, React-native charting for the analytics panel |
| **Icons** | Lucide React | Clean, consistent icon set (already bundled with Shadcn) |
| **Color Theme** | Staples red (#CC0000) as primary, neutral grays, white cards on light gray background | Matches the mockup's branding |

> [!TIP]
> Shadcn/ui components are **copy-pasted into the project**, not installed as a dependency. This means full customization control — we can tweak every component to match the Staples brand without fighting a library's opinions.

---

## Key Design Decisions Needed

1. **Conversational Agent**: Should it return **mock AI responses** (hardcoded for demo) or just be a visual shell with no interaction?
2. **YAML Preview**: Read-only with a copy button, or **editable** (Monaco-style) so power users can hand-tweak?
3. **Templates**: Should we pre-load templates from the existing `custom_audience_request.yml` entries, or keep the template gallery empty for the POC?
4. **Analytics panel**: Fully mocked with static data, or should we wire it to show **stats computed from the YAML** (e.g., count of active audiences, filter complexity score)?
5. **Routing**: Single-page with tabs, or **multi-page with React Router** (Dashboard → Builder → Audiences → Analytics)?
