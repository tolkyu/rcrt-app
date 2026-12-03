# Tooling dependency repair - 2026-12-02

The hosted static gate on PR #25 found two unaccepted high-severity tooling advisories. No audit exemption or threshold changed.

| Parent          | Dependency | Locked before | Fixed pin | Advisory                                                                              |
| --------------- | ---------- | ------------- | --------- | ------------------------------------------------------------------------------------- |
| postman-runtime | node-forge | 1.3.1         | 1.4.1     | [RSA signature verification](https://github.com/advisories/GHSA-2g46-22mc-6gwp)       |
| puppeteer-core  | ws         | 8.22.1        | 8.23.0    | [Automatic pong memory exhaustion](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) |

Parent-scoped overrides change only these two transitive packages. Postman runtime pins the old forge version exactly; the ws update satisfies Puppeteer's existing range. Direct dependencies and application source are unchanged.

Validation: frozen-lockfile install, `audit:check`, 36 focused dependency-audit/Postman/Lighthouse units, both CLI version commands, and YAML formatting passed. A local compatibility probe resolved each package through its real parent, checked valid and altered RSA signatures, and exchanged a WebSocket message and ping/pong over loopback. This is a compatibility smoke check, not an exploit regression test. Local Newman suites and production builds were not repeated; hosted CI remains required.

Independent security and code reviews approved this exact dependency diff on 2026-12-02 (TOOLING-SEC-02 and TOOLING-REVIEW-02). Both independently resolved the real parent packages and passed the RSA and WebSocket compatibility probe; code review also verified that no other graph edges changed. The coordinator reran `pnpm audit:check` successfully and checked the diff. No exemptions or thresholds changed.

Implementation and local review are complete. Hosted CI is still a merge gate; it was not awaited. This tooling repair does not reopen completed product slices.

On 2026-12-03 the owner explicitly authorized commit and push of this branch without merge. The coordinator confirmed the same dependency diff/base and reran `pnpm audit:check` successfully before publishing. Existing passing install, compatibility and focused-unit evidence was retained.
