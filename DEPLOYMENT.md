# Deploying the Rust Design Patterns Book

## Recommended: GitHub Pages

The repository contains a GitHub Actions workflow that builds the Rust static-site generator and deploys `dist/` to GitHub Pages.

### 1. Create the GitHub repository

Initialize and publish the project:

```sh
cd /home/abhi/rustlld
git init
git add .
git commit -m "Initial Rust design patterns book"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/rustlld.git
git push -u origin main
```

Replace `YOUR_USERNAME/rustlld.git` with the repository you create on GitHub.

### 2. Enable GitHub Pages

In the GitHub repository:

1. Open **Settings**.
2. Open **Pages** under **Code and automation**.
3. Set **Source** to **GitHub Actions**.

The workflow will run automatically after a push to `main`.

### 3. Open the deployed site

After the workflow finishes, GitHub provides the public URL in:

- **Actions** → the latest **Build and deploy book** run → **Deploy** step
- **Settings** → **Pages**

The URL is usually:

```text
https://YOUR_USERNAME.github.io/rustlld/
```

## Rebuilding locally

```sh
cd /home/abhi/rustlld
cargo run
python3 -m http.server 4173 --directory dist
```

The deployed artifact is the complete `dist/` directory. Do not commit `dist/` or `target/`; both are ignored.

## Updating the book

Edit files under `chapters/`, then commit and push:

```sh
git add chapters assets src Cargo.toml README.md .github

git commit -m "Update book reader"
git push origin main
```

The GitHub Actions workflow rebuilds and deploys every push to `main`.

## Custom domain

To use a custom domain, configure it in **Settings → Pages** and add the domain's DNS records. GitHub Pages may create a `CNAME` file in the repository or deployment artifact; preserve it if it is generated.

## Repository permissions

The workflow requires GitHub Actions to be allowed to use Pages. GitHub organizations or policies may require Pages deployment permissions in repository settings.
