import fp from 'fastify-plugin';
import { connectMongo, type Mongo } from './mongo.js';

declare module 'fastify' {
  interface FastifyInstance {
    mongo: Mongo;
  }
}

export interface DbPluginOptions {
  /** Connect to this URL and database... */
  url?: string;
  dbName?: string;
  /** ...or use an existing connection (tests). The caller then owns closing it. */
  mongo?: Mongo;
}

/** Puts the Mongo connection on `app.mongo` and closes it when the app closes. */
export const dbPlugin = fp<DbPluginOptions>(
  async (app, opts) => {
    let mongo = opts.mongo;
    const owned = !mongo;
    if (!mongo) {
      if (!opts.url || !opts.dbName) {
        throw new Error('dbPlugin requires either `url` + `dbName` or `mongo`');
      }
      mongo = await connectMongo(opts.url, opts.dbName);
      app.log.info({ db: mongo.db.databaseName }, 'connected to MongoDB');
    }
    app.decorate('mongo', mongo);
    if (owned) {
      app.addHook('onClose', async () => {
        await mongo.client.close();
      });
    }
  },
  { name: 'db' },
);
