// The auth store is deliberately not exported here: only the auth routes and
// middleware import './auth-store.js' directly.
export { openDatabase } from './database.js'
export { createUserStore } from './user-store.js'
