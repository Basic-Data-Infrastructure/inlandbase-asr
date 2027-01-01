# Design system

Every component of the new portal designs, each with its Storybook stories: colours and type, the shared
components, and the admin and participant portal's own components.

```sh
cd design-system
npm ci
npm run storybook        # http://localhost:6009
```

Nothing outside this folder uses it. The portals, the Maven build and the releases do not read it, so a change here
cannot change a screen.

| Path | What it holds |
|------|---------------|
| `stories/shared/` | Stories of what both portals share |
| `stories/admin/`, `stories/participant/` | Stories of one portal's own components |
| `src/` | The components, with the tokens, texts and mock data they need to render |

## How a component reaches a screen

The components here are ahead of the ones the portals run. A screen's own pull request moves the components it needs to
where the portal reads them: shared ones to [BDI Core](https://github.com/Basic-Data-Infrastructure/bdi-core)'s
`portal-shared`, a portal's own to that portal. Once every screen has done so, this folder can go.
