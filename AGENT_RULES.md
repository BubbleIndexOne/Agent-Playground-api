# Architectural & Code Quality Standards for AI Agents

> **Target Audience**: All AI coding assistants, agents, and automated refactoring tools (Antigravity, Cursor, Windsurf, Copilot, Claude Code, etc.).
> **Scope**: Applied universally across all frontend (`.tsx`, `.ts`) and backend (`.ts`, `.js`) codebases.
> **Enforcement**: Zero exceptions. Every file authored, edited, or reviewed must adhere strictly to these 6 golden rules.

---

## 1. Zero Logic in Presentation Files (`.tsx`)

### The Rule
A `.tsx` file is **strictly a declarative presentation layer**. It defines structure and visual layout only.
- **FORBIDDEN in `.tsx`**:
  - Standalone function declarations (e.g., `function calculateSummary(...)`).
  - Business logic, arithmetic calculations, data transformations, or array filtering/sorting.
  - Imperative `if / else` branching logic (use declarative JSX ternaries or extracted subcomponents).
  - Variable/constant declarations or magic numbers (e.g., config objects, mock lists, layout numbers).
  - Direct asynchronous orchestrations, API calls, or multi-step state mutations.
- **MANDATORY**:
  - All state, effects, event handlers, and data transformations must be migrated to a respective modular `.ts` companion file (typically a headless presenter hook `use<ComponentName>Presenter.ts` or view controller).

### Generalized Example

```tsx
// ❌ FORBIDDEN in .tsx (Contains standalone functions, if-else logic, and data transformation)
function computeDiscount(price: number, tier: string) {
  if (tier === 'vip') return price * 0.8;
  return price * 0.95;
}

export function OrderSummaryView({ basePrice, customerTier }: Props) {
  const [promoCode, setPromoCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!promoCode.trim()) return;
    setIsSubmitting(true);
    try {
      await orderApi.applyPromo(promoCode);
    } finally {
      setIsSubmitting(false);
    }
  };

  const finalAmount = computeDiscount(basePrice, customerTier);

  return (
    <div>
      <p>Total: {finalAmount}</p>
      <input value={promoCode} onChange={(e) => setPromoCode(e.target.value)} />
      <button onClick={handleSubmit} disabled={isSubmitting}>Apply</button>
    </div>
  );
}
```

```ts
// ✅ PRESCRIBED companion file: useOrderSummaryPresenter.ts
import { useState } from 'react';
import { calculateFinalAmount } from '../utils/pricing.utils';
import { orderApi } from '../services/order.service';

export function useOrderSummaryPresenter(basePrice: number, customerTier: string) {
  const [promoCode, setPromoCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const onPromoChange = (val: string) => setPromoCode(val);

  const onApplyPromo = async () => {
    if (!promoCode.trim()) return;
    setIsSubmitting(true);
    try {
      await orderApi.applyPromo(promoCode);
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalAmount = calculateFinalAmount(basePrice, customerTier);

  return { promoCode, isSubmitting, totalAmount, onPromoChange, onApplyPromo };
}
```

```tsx
// ✅ PRESCRIBED in .tsx (Pure declarative view consuming companion hook)
import { useOrderSummaryPresenter } from './useOrderSummaryPresenter';

export function OrderSummaryView({ basePrice, customerTier }: Props) {
  const { promoCode, isSubmitting, totalAmount, onPromoChange, onApplyPromo } =
    useOrderSummaryPresenter(basePrice, customerTier);

  return (
    <div className="summary-card">
      <p>Total: {totalAmount}</p>
      <input value={promoCode} onChange={(e) => onPromoChange(e.target.value)} />
      <button onClick={onApplyPromo} disabled={isSubmitting}>Apply</button>
    </div>
  );
}
```

---

## 2. Centralized Constants, Mock Fixtures & Zero Magic Numbers

### The Rule
- **Zero Inline Literals**: No constants, configuration dictionaries, magic numbers (e.g. `20`, `300`, `5000`), regex patterns, or variable declarations may exist in component or route files.
- **Centralization**:
  - `constants.ts` (or `constants.js`): Production operational configurations, pagination limits, debounce intervals, query keys, route paths, and UI sizing token maps.
  - `mock_constants.ts` (or `mock_constants.js`): Mock datasets, placeholder items, template catalogs, or seed objects for features currently in TODO or staging.

### Generalized Example

```ts
// ❌ FORBIDDEN: Magic numbers, inline regex, and hardcoded mock data in code files
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOCK_ITEMS = [
  { id: '1', title: 'Sample Item 1', score: 98 },
  { id: '2', title: 'Sample Item 2', score: 85 }
];

export async function fetchItems(page: number) {
  const pageSize = 25; // ❌ Magic number
  if (page > 100) throw new Error('Exceeded limit'); // ❌ Magic number
  // ...
}
```

```ts
// ✅ PRESCRIBED: Centralized in constants or mock_constants
// constants/feature.constants.ts
export const VALIDATION_PATTERNS = {
  EMAIL: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
} as const;

export const PAGINATION_LIMITS = {
  DEFAULT_PAGE_SIZE: 25,
  MAX_ALLOWED_PAGES: 100,
} as const;

// constants/mock_constants.ts
export const FEATURE_CATALOG_MOCK: ReadonlyArray<CatalogItem> = [
  { id: '1', title: 'Sample Item 1', score: 98 },
  { id: '2', title: 'Sample Item 2', score: 85 },
];
```

---

## 3. Strict 300 SLOC Hard Budget

### The Rule
- **No code file may exceed 300 lines of code** (including comments, schemas, routes, and tests).
- If any file approaches or exceeds 300 lines, it must immediately be decomposed into smaller, single-responsibility modules.

### Decomposition Strategies by Layer:
1. **Frontend Large Views / Pages (>300 lines)**:
   - Extract visual sub-sections into child components `<150` lines each (e.g., `HeaderSection.tsx`, `FilterToolbar.tsx`, `ItemCardGrid.tsx`, `DetailsModal.tsx`).
   - Extract stateful controllers and event listeners into a companion `usePresenter.ts` `<200` lines.
2. **Backend Large Routers (>300 lines)**:
   - Split monolithic routers into modular sub-routers grouped by responsibility (e.g., `user.browse.ts`, `user.auth.ts`, `user.admin.ts`).
   - Move SQL queries and database logic from route handlers into dedicated service/repository files (`src/services/`).
3. **Monolithic Test Suites (>300 lines)**:
   - Never accumulate all test cases for a domain into a single giant `<feature>.test.ts` file.
   - Tests must be organized into a dedicated feature directory: `tests/<layer>/<feature>/`.
   - Each sub-module must have a self-describing filename declaring exactly what capability it tests (e.g., `<feature>.<capability>.test.ts`, `<feature>.validation.test.ts`, `<feature>.auth.test.ts`), with shared setup/fixtures isolated in a companion `<feature>.test-fixtures.ts`.
   - Every individual test file must remain strictly `< 250` lines.
4. **Large Schema / Doc Definitions (>300 lines)**:
   - Extract large specifications (such as OpenAPI specs) or extensive schema files into separate domain schema modules.

---

## 4. OOP, Class, and Domain Model Isolation

### The Rule
- Each Object-Oriented class, custom error class, domain entity model, or stateful engine must be isolated in its **own individual file** (e.g., `src/domain/UserSession.ts`, `src/errors/NetworkTimeoutError.ts`).
- If an entity involves complex behaviors, it must be housed in a dedicated folder with appropriate interfaces and sub-types.
- **FORBIDDEN**:
  - Defining multiple classes in a single file.
  - Embedding class declarations inside route files, utility modules, or UI component files.
  - Mixing UI rendering logic inside class components (use functional components with presenter hooks).

### Generalized Example

```ts
// ❌ FORBIDDEN: Multiple classes or classes embedded in utility/route files
// utils/network.ts
export class HttpError extends Error { ... }
export class TimeoutError extends Error { ... }
export class ApiClient { ... } // ❌ Multiple classes co-located
```

```ts
// ✅ PRESCRIBED: Each class in its dedicated file
// errors/HttpError.ts
export class HttpError extends Error { ... }

// errors/TimeoutError.ts
export class TimeoutError extends Error { ... }

// clients/ApiClient.ts
export class ApiClient { ... }
```

---

## 5. Complete Modularity, Inversion of Control & Zero-Blast Swappability

### The Rule
Every feature must be architected so that any component, data source, or third-party dependency can be swapped with minimal changes.
- **Interface-Driven Design**: High-level modules and UI hooks depend on TypeScript interfaces / abstract contracts, not concrete database queries or SDK clients.
- **Pluggable Storage / Service Adapters**: Features that consume data (e.g., local mock constants vs live backend API) must access data through a repository interface. Transitioning from mock constants to real APIs must require updating only the repository binding, with zero changes to UI components.
- **Low Coupling & Encapsulation**: Cross-module imports must only consume public entry points (`index.ts`), never reaching into internal private files of other features.

### Generalized Example

```ts
// ✅ PRESCRIBED: Repository Interface Pattern for Zero-Blast Swappability
// domain/repositories/IItemRepository.ts
export interface IItemRepository {
  listItems(): Promise<Item[]>;
}

// infrastructure/MockItemRepository.ts (consumes mock_constants.ts)
export class MockItemRepository implements IItemRepository {
  async listItems(): Promise<Item[]> {
    return MOCK_ITEMS_DATA;
  }
}

// infrastructure/ApiItemRepository.ts (consumes live backend)
export class ApiItemRepository implements IItemRepository {
  async listItems(): Promise<Item[]> {
    const res = await apiClient.get('/items');
    return res.data;
  }
}

// Caller consumes IItemRepository: swapping Mock <-> Api requires 1 line config change.
```

---

## 6. Pre-Flight Verification Checklist for Agents

Before completing any task or opening a pull request, every agent must verify:
- [ ] **TSX Purity**: Every `.tsx` file contains only declarative JSX; all helper functions, handlers, and if-else logic reside in companion `.ts` presenter files.
- [ ] **Constants Centralized**: Zero magic numbers or inline configs in code files; mock datasets reside strictly in `mock_constants.ts` and production configs in `constants.ts`.
- [ ] **Hard Line Budget (<300 SLOC)**: `wc -l` confirms no modified or created file exceeds 300 lines.
- [ ] **OOP Isolation**: Every class or custom error resides in its own dedicated file.
- [ ] **High Modularity**: Dependencies rely on interfaces or abstraction layers, allowing pluggable swapping.
- [ ] **Typecheck Clean**: `npm run lint` / `tsc --noEmit` passes with 0 errors.
- [ ] **Tests Green**: Automated test suite passes completely.
