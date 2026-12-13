# Vendored packages

Development builds only. Released versions install every package from a published release.

| File                                    | Source                                                                                                                    | SHA-256                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `meety-labs-nexus-client-0.4.2-dev.tgz` | [meety-nexus](https://github.com/russlank/meety-nexus) commit `65a79be`, `npm run pack:client` (the pack is reproducible) | see [SHA256SUMS](SHA256SUMS) |

`ci/gates.sh` checks the sums before installing. To replace the package, pack it again in
meety-nexus, copy the tarball here, update `SHA256SUMS`, this table and the dependency in
`package.json`, and run `npm install`.
