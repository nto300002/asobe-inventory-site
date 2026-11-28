declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    APP_ORIGIN?: string;
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    INVENTORY_BOOTSTRAP_ADMIN_EMAIL?: string;
    INITIAL_INVENTORY_DATA?: string;
  }
}
