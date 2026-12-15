# japanese

A local site for my Japanese notes.

```sh
npm start   # then open http://localhost:3000
```

No dependencies — just Node. Vocabulary is saved to `data/vocabulary.json`, so it's tracked in git.

## Read-only site

`site/` is a second, read-only frontend that's published to GitHub Pages. It lists each word with only its dictionary form and meaning; expanding a word shows the notes and its other forms blurred out, and tapping a form animates the rule that builds it before showing it. It's deliberately separate from the editing app in `public/` and can diverge from it. The two share only the data and the algorithms (`public/conjugate.js`).

```sh
npm run build:site   # writes _site/index.html
```

`.github/workflows/pages.yml` rebuilds and deploys it on every push to `main` that changes the data, the conjugation rules or `site/`.
