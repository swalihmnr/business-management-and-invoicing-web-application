import '../src/config/environment';
import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { Customer } from '../src/models/Customer';
import { AuditLog } from '../src/models/AuditLog';

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  const password = process.argv[3];
  const name = process.argv[4] || 'Licensing Administrator';

  if (!email || !password || password.length < 10) {
    console.error('Usage: npx tsx scripts/create-admin.ts <email> <password(min 10 chars)> [name]');
    process.exit(1);
  }

  await connectDatabase();
  const passwordHash = await bcrypt.hash(password, 12);

  let admin = await Customer.findOne({ email });
  if (admin) {
    admin.role = 'super_admin';
    admin.emailVerified = true;
    admin.accountStatus = 'active';
    admin.passwordHash = passwordHash;
    await admin.save();
  } else {
    admin = await Customer.create({
      name,
      email,
      passwordHash,
      emailVerified: true,
      accountStatus: 'active',
      role: 'super_admin',
    });
  }

  await AuditLog.create({
    administratorId: admin._id,
    action: 'CLI_SUPER_ADMIN_BOOTSTRAP',
    entityType: 'Customer',
    entityId: String(admin._id),
    reason: 'Bootstrapped via create-admin CLI script',
  });

  console.log(`Super admin ready: ${admin.email} (${admin.id})`);
  await disconnectDatabase();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

