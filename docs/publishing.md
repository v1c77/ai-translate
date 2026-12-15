# Publishing to Extension Marketplaces

`.github/workflows/release.yml` automatically builds, tests, packages `.vsix`, publishes a **GitHub Release**, and publishes to both mainstream extension registries whenever a `v*` tag is pushed:

| Registry | Covers | Required GitHub Secret |
| --- | --- | --- |
| **Visual Studio Marketplace** (`marketplace.visualstudio.com`) | VS Code / VS Code Insiders | `VSCE_PAT` |
| **Open VSX Registry** (`open-vsx.org`) | Cursor / Antigravity IDE / Windsurf / VSCodium / Trae / Kiro | `OVSX_PAT` |

If either secret is not configured yet, that publish step is skipped cleanly without failing the GitHub Release.

---

## 1. Visual Studio Marketplace (`VSCE_PAT`)

1. Sign in to [Azure DevOps](https://dev.azure.com/) and create a Personal Access Token:
   - **Organization**: `All accessible organizations`
   - **Scopes**: Custom defined → **Marketplace** → **Manage**
2. Sign in to the [Visual Studio Marketplace Publisher Portal](https://marketplace.visualstudio.com/manage) and create the publisher ID matching `package.json` (`v1c77`).
3. Save the token to GitHub Actions secrets:
   ```bash
   GH_HOST=github.com gh secret set VSCE_PAT -R v1c77/ai-translate
   ```

## 2. Open VSX Registry (`OVSX_PAT`)

1. Sign in to [open-vsx.org](https://open-vsx.org/) with your GitHub account.
2. In **Settings → Access Tokens**, generate a Personal Access Token.
3. Claim/create the publisher namespace `v1c77` (first time only):
   ```bash
   npx --yes ovsx create-namespace v1c77 -p <YOUR_OVSX_PAT>
   ```
   *(If Eclipse Foundation Publisher Agreement prompt appears on open-vsx.org, accept it in Settings → Publisher Agreements first.)*
4. Save the token to GitHub Actions secrets:
   ```bash
   GH_HOST=github.com gh secret set OVSX_PAT -R v1c77/ai-translate
   ```

## 3. Triggering a Publish

- **Normal release**: push a tag such as `v0.1.2`:
  ```bash
  git tag -a v0.1.2 -m "Release v0.1.2" && git push origin v0.1.2
  ```
- **Publish an existing tag after adding secrets**: run the `Release` workflow manually from GitHub Actions (`workflow_dispatch`) or via CLI:
  ```bash
  GH_HOST=github.com gh workflow run release.yml -R v1c77/ai-translate -f tag=v0.1.1 -f publish_markets=true
  ```
