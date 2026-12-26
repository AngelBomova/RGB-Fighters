import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import Stripe from 'stripe'

test('only valid paid cosmetic sessions grant an account-wide item, once',async t=>{
  const secret=randomUUID()
  Object.assign(process.env,{NODE_ENV:'test',USE_SQLITE:'1',SQLITE_DB_FILE:':memory:',
    STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:secret,FRONTEND_URL:'http://localhost:5173'})
  const {default:db,initializeDatabase}=await import('../server/db.js')
  const {stripeWebhook}=await import('../server/routes/shop.js')
  await initializeDatabase()
  t.after(()=>db.close())
  await db.query("INSERT INTO users (username,email,password_hash) VALUES ('Player','player@example.invalid','unused')")
  const stripe=new Stripe('sk_test_fixture')
  const session={payment_status:'paid',currency:'usd',amount_total:400,mode:'payment',metadata:{rgbUser:'1',rgbItem:'kabuto'}}
  async function deliver(data,key=secret){
    const payload=JSON.stringify({type:'checkout.session.completed',data:{object:data}})
    const signature=stripe.webhooks.generateTestHeaderString({payload,secret:key})
    let status
    await stripeWebhook({body:Buffer.from(payload),headers:{'stripe-signature':signature}},{sendStatus(code){status=code}})
    return status
  }
  const inventory=async()=> (await db.query('SELECT achievement_key FROM achievements WHERE user_id=1')).rows.map(r=>r.achievement_key)
  assert.equal(await deliver(session,'invalid'),400)
  for(const invalid of [{amount_total:100},{currency:'eur'},{payment_status:'unpaid'},{metadata:{rgbUser:'1',rgbItem:'crown'}}]){
    await deliver({...session,...invalid})
  }
  assert.deepEqual(await inventory(),[])
  assert.equal(await deliver(session),200)
  assert.equal(await deliver(session),200)
  assert.deepEqual(await inventory(),['cosmetic:kabuto'])
})
