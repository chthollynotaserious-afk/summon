# Attaching desktop release files

The repository owner may upload directly with `gh release upload` or use the manual **Attach verified desktop assets to a draft** workflow. The workflow is for environments where the GitHub Releases upload hostname is unavailable. It has no push, pull request or schedule trigger. It never publishes a release.

1. Build from the exact tagged merge on `main`, wait for successful push CI, and verify the extracted programs. Create an owner-authored draft with the matching prerelease flag.
2. Use a **public distribution only** directory containing the three ZIPs from the desktop packager, `RELEASE-NOTES.en.md`, `RELEASE-NOTES.zh-CN.md`, and `SHA256SUMS` covering every other file. For builds with an updater also include `desktop-update.json` and its signed merge trailers. Review every file and its size first. Staging creates addressable objects in the same public repository. Never include private files.
3. Run the following from a trusted checkout. Substitute the reviewed directory, release tag, 40-digit commit and numeric draft ID.

```sh
python3 -I scripts/release-assets.py stage "$PUBLIC_DIR" "$TAG" "$COMMIT" "$DRAFT_ID"
```

4. Check the printed object ID and SHA-256 transfer record against the intended release. The owner can run that exact `gh workflow run` command on main. The job only reads and hashes those bytes. Its sole write operation attaches missing files to the validated draft. A conflicting digest, incomplete upload or unexpected file stops the job. Repeating it skips previously verified files.
5. Inspect the draft, compare all asset sizes and server digests, then publish separately. Download all public URLs and verify the checksums again. Keep older assets and stable releases intact.

The Git data API is used only for temporary transfer. It creates no branches or tags. Unreferenced objects may be collected by GitHub, so keep the original build outputs until public verification is complete.
