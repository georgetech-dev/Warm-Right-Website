# Printed QR links

The QR codes point to one permanent page, `land.html`. The `source` chooses the
message or destination. Keep this page in the website root alongside `index.html`.

| Printed item | URL | Initial behaviour |
| --- | --- | --- |
| Christmas card | https://warmright.uk/land.html?source=christmas-2026 | Christmas 2026 thank you, with contact and booking buttons |
| Bookmark | https://www.warmright.uk/land.html?source=bookmark | Reading-themed thank you, with contact and booking buttons |
| Boiler magnet | https://www.warmright.uk/land.html?source=magnet | Year-round welcome, with contact and booking buttons |

The live site redirects `www.warmright.uk` to `warmright.uk`. The path and query
must remain intact. Both hostnames should lead to the same campaign.

## Change a message or destination

Edit `assets/js/landing-config.js`. Each source has its own text and a `redirect`.
An empty `redirect: ''` displays that source's welcome page.

To send the magnet to fault finding when ready, set **only the magnet entry** to
`redirect: 'support/common-faults.html'` (or the actual future fault-finding path).
The card and bookmark keep their own pages. Only destinations on the same website
are accepted. Self-redirects are ignored.

Update the configuration script's `?v=1` in `land.html` to `?v=2` (and increment it
on later edits), commit and publish the changes. The printed QR stays the same.
The Christmas page stays available until you choose to edit or redirect it; it
does not expire automatically.

Missing or unknown sources show a generic welcome. Without JavaScript, visitors
still get the generic page and working contact and booking links. All primary
content is static and requires no database, API keys or Supabase changes.

## Updating the Windows copy

After these changes are merged into `master`, fetch/pull in GitHub Desktop (or
run `git pull` from the existing local repository). This brings the new files to
the synced C: drive folder. Check and preserve any uncommitted local work first.
