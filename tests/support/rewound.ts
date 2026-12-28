import type { Sql, TransactionSql } from 'postgres';

export const rewound = (
  admin: Sql,
  run: (tx: TransactionSql) => PromiseLike<unknown>,
) =>
  admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await run(tx);
  });
