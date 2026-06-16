# Publishes new `main` commits to the PUBLIC repo as incremental history.
#
# Unlike the AwoX API, this repo's history is already secret-free (the only secrets — per-backend API
# keys — live in the git-ignored appsettings.Development.json and were never committed). So the public
# branch (`public-main`) is rooted at the FULL real history, and this script just keeps it growing by
# CHERRY-PICKING every `main` commit made since the last publish, then fast-forward pushing it to
# public/main. Using cherry-pick (not a plain push) keeps the mechanism identical to the API's and
# robust even if the two branches ever diverge. The `last-published` tag marks how far `main` has been
# mirrored.
#
#   .\scripts\publish.ps1
#
# First-time setup (once the public repo exists and `public-main` has been pushed to public/main):
#   git tag last-published main
#
# CAVEAT: every `main` commit after the tag becomes public. Keep secrets out of `main` (they belong in
# the git-ignored appsettings.Development.json), and they stay out of the public repo.

param(
    [string]$Remote = "public",
    [string]$PublicBranch = "public-main",
    [string]$Marker = "last-published"
)
$ErrorActionPreference = "Stop"

git rev-parse --verify "refs/tags/$Marker" *> $null
if ($LASTEXITCODE) { throw "Tag '$Marker' not found. Set it once: git tag $Marker <sha matching the public snapshot>." }

$new = git rev-list --reverse "$Marker..main"
if (-not $new) { Write-Host "Nothing new to publish (public is up to date with main)."; return }
$count = ($new | Measure-Object).Count

git switch $PublicBranch
try {
    git cherry-pick "$Marker..main"
    if ($LASTEXITCODE) { throw "cherry-pick conflict — resolve it, 'git cherry-pick --continue', push '$PublicBranch:main', then 'git tag -f $Marker main'." }
    git push $Remote "${PublicBranch}:main"
    if ($LASTEXITCODE) { throw "push to $Remote failed." }
    git tag -f $Marker main *> $null
    Write-Host "Published $count commit(s) to $Remote/main."
}
finally {
    git switch main *> $null
}
