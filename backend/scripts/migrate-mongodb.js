#!/usr/bin/env node

const { MongoClient } = require('mongodb');

function getArg(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) {
    return fallback;
  }

  return process.argv[index + 1] || fallback;
}

async function main() {
  const sourceUri = getArg('--source', process.env.SOURCE_MONGODB_URI);
  const targetUri = getArg('--target', process.env.TARGET_MONGODB_URI);
  const sourceDbName = getArg('--source-db', process.env.SOURCE_DB_NAME || 'test');
  const targetDbName = getArg('--target-db', process.env.TARGET_DB_NAME || 'test');
  const skipIndexes = process.argv.includes('--skip-indexes');

  if (!sourceUri || !targetUri) {
    throw new Error(
      'Missing source or target MongoDB URI. Use --source/--target or SOURCE_MONGODB_URI/TARGET_MONGODB_URI.'
    );
  }

  const sourceClient = new MongoClient(sourceUri, { serverSelectionTimeoutMS: 20000 });
  const targetClient = new MongoClient(targetUri, { serverSelectionTimeoutMS: 20000 });

  try {
    await sourceClient.connect();
    await targetClient.connect();

    const sourceDb = sourceClient.db(sourceDbName);
    const targetDb = targetClient.db(targetDbName);

    const collections = await sourceDb.listCollections().toArray();
    console.log(`Migrating ${collections.length} collection(s) from ${sourceDbName} to ${targetDbName}`);

    for (const collectionInfo of collections) {
      const name = collectionInfo.name;
      const sourceCollection = sourceDb.collection(name);
      const targetCollection = targetDb.collection(name);

      const existingTargetCollections = await targetDb.listCollections({ name }).toArray();
      if (existingTargetCollections.length) {
        await targetCollection.drop().catch(() => {});
      }

      const documents = await sourceCollection.find({}).toArray();

      if (documents.length) {
        await targetCollection.insertMany(documents, { ordered: false });
      } else {
        await targetDb.createCollection(name);
      }

      if (!skipIndexes) {
        const indexes = await sourceCollection.indexes();
        for (const index of indexes) {
          if (index.name === '_id_') {
            continue;
          }

          const { key, name: indexName, ns, v, ...options } = index;
          await targetCollection.createIndex(key, { name: indexName, ...options });
        }
      }

      console.log(`Migrated ${name}: ${documents.length} document(s)`);
    }

    console.log('Migration completed successfully.');
    if (skipIndexes) {
      console.log('Indexes were skipped on purpose.');
    }
  } finally {
    await sourceClient.close();
    await targetClient.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
