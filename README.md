# Charades ESL

A bilingual charades game (English/Spanish) with team scoring, round timers, skip rules, category toggles, and photo-backed word cards.

## Live App

- GitHub Pages: [https://bderiel.github.io/charades-esl/](https://bderiel.github.io/charades-esl/)

## Local Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

## GitHub Pages Deployment

This repo includes a GitHub Actions workflow at `.github/workflows/deploy-pages.yml`.

1. Push to `main`.
2. In GitHub repo settings, set **Pages** source to **GitHub Actions**.
3. The workflow builds with Vite and deploys `dist` to Pages.

## Tech

- Vite
- React + TypeScript
- Tailwind CSS
- shadcn/ui-style components
