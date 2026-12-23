/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare module 'sql.js' {
  export interface QueryExecResult {
    columns: string[];
    values: Array<Array<number | string | Uint8Array | null>>;
  }

  export interface Statement {
    run(values?: Array<number | string | Uint8Array | null>): void;
    free(): boolean;
  }

  export interface SqlJsDatabase {
    run(sql: string, params?: Array<number | string | Uint8Array | null>): SqlJsDatabase;
    exec(sql: string): QueryExecResult[];
    prepare(sql: string): Statement;
    export(): Uint8Array;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | Buffer | null) => SqlJsDatabase;
  }

  export default function initSqlJs(config?: {
    locateFile?: (file: string, prefix: string) => string;
  }): Promise<SqlJsStatic>;
}
