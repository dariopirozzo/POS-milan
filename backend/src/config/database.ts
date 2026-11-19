import mongoose from 'mongoose';

const READY_STATES: Record<number, string> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};
const RETRY_DELAY_MS = Number(process.env.MONGODB_RETRY_DELAY_MS || 10000);

let isConnecting = false;
let retryTimer: NodeJS.Timeout | null = null;

function scheduleReconnect() {
  if (retryTimer || isConnecting || mongoose.connection.readyState === 1) {
    return;
  }

  retryTimer = setTimeout(() => {
    retryTimer = null;
    void connectDatabase();
  }, RETRY_DELAY_MS);
}

export function getDatabaseStatus() {
  const readyState = mongoose.connection.readyState;

  return {
    readyState,
    state: READY_STATES[readyState] || 'unknown',
    isConnected: readyState === 1,
  };
}

export async function connectDatabase() {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error('MONGODB_URI is not defined in environment variables');
  }

  if (isConnecting || mongoose.connection.readyState === 1) {
    return;
  }

  isConnecting = true;

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000,
    });
    console.log('MongoDB connected');
  } catch (error) {
    console.error('MongoDB connection failed:', error);
    scheduleReconnect();
  } finally {
    isConnecting = false;
  }
}

mongoose.connection.on('disconnected', () => {
  console.warn(`MongoDB disconnected. Retrying in ${RETRY_DELAY_MS}ms.`);
  scheduleReconnect();
});

mongoose.connection.on('error', (error) => {
  console.error('MongoDB error:', error);
});
