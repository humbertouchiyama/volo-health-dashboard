---
unit: u1
intent: labs-explanation-panel
depth: D0
packaging: independent
after: []
verify: grep -q "panel:.'#141418'" src/constants/theme.ts && grep -q "backgroundColor:.colors.panel" src/features/scores/components/marker-panel.tsx && grep -q "labs-detail" src/features/labs/components/__tests__/labs-screen.test.tsx && CI=1 npx jest src/features/labs/components/__tests__/labs-screen.test.tsx src/features/labs/components/__tests__/labs-focus.test.tsx src/features/scores/components/__tests__/marker-panel.test.tsx
merge: hold
---

# Labs: the open marker's explanation sits in a panel-colored box

## Problem

On Labs, the open marker's description, history chart and area chips sit directly on the screen
background (`src/features/labs/components/marker-row.tsx`, `detail` style), so nothing shows that
they explain that marker. The Scores marker sheet uses #141418, held as a local constant in
`src/features/scores/components/marker-panel.tsx`.

## Change

1. `src/constants/theme.ts`: add `panel: '#141418'` to the palette.
2. `marker-row.tsx`: give the detail view `testID="labs-detail"`, background `colors.panel`, border
   `colors.lineStrong`, style `detail: { marginBottom: 16, padding: 14, borderWidth: 1, borderRadius: 12 }`.
   The selected history dot fills with `colors.panel`.
3. `marker-panel.tsx`: remove the `PANEL` constant and set `backgroundColor: colors.panel` on the sheet.
4. `labs-screen.test.tsx`: add a test for the box color.

```tsx
it('puts the open marker explanation in a panel-colored box', async () => {
  await ready();
  const style = StyleSheet.flatten(screen.getByTestId('labs-detail').props.style);
  expect(style.backgroundColor).toBe('#141418'); // labs-explanation-panel AC 1
});
```

## Acceptance criteria

- AC 1 The open marker's detail box (description, history chart, area chips) has background #141418.
- AC 2 The box has a 1 px `lineStrong` border, radius 12, padding 14 and bottom margin 16.
- AC 3 The selected history dot is filled with the panel color.
- AC 4 The Scores marker sheet takes its background from the shared `panel` color and stays #141418.
- AC 5 In the focused Labs view only the focused row keeps the #15151B fill, and the box shows inside it.
- AC 6 Closed rows show no box, and opening, closing and area chip navigation behave as before.
