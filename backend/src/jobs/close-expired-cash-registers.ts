import mongoose from 'mongoose';
import { connectDatabase } from '../config/database';
import { cashRegisterService } from '../services/cash-register.service';

async function run() {
  await connectDatabase();
  const result = await cashRegisterService.closeExpiredSessions();
  console.log(JSON.stringify({ event: 'cash-register.auto-close', ...result }));
  await mongoose.disconnect();
  process.exit(0);
}

run().catch(async (error) => {
  console.error('Automatic cash-register closure failed', error);
  await mongoose.disconnect().catch(() => undefined);
  process.exitCode = 1;
});
