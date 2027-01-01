import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {unlink} from 'node:fs/promises'
import bcrypt from 'bcryptjs'

// Provision the existing owner before starting the server. No public signup
// path, even in tests, may grant this account.
export async function ownerFixture(password) {
  const file=join(tmpdir(),'rgb-test-'+randomUUID()+'.sqlite')
  process.env.USE_SQLITE='1'
  process.env.SQLITE_DB_FILE=file
  const {default:db,initializeDatabase}=await import('../server/db.js')
  await initializeDatabase()
  await db.query('INSERT INTO users(email,username,password_hash) VALUES ($1,$2,$3)',
    ['owner@local','Server Owner',await bcrypt.hash(password,10)])
  for(const name of ['Rainbow','Monochrome','Transparent'])
    await db.query('INSERT INTO users(email,username,password_hash) VALUES ($1,$2,$3)',[name+'@local',name,await bcrypt.hash(password,4)])
  await db.close()
  return {file,cleanup:()=>unlink(file)}
}
