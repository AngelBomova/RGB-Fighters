import express from 'express'
import Stripe from 'stripe'
import pool from '../db.js'
import {items,owns} from '../combat/cosmetics.js'
import {verifyToken} from '../middleware/auth.js'

const {STRIPE_SECRET_KEY,STRIPE_WEBHOOK_SECRET,FRONTEND_URL}=process.env
export const shopEnabled=!!(STRIPE_SECRET_KEY && STRIPE_WEBHOOK_SECRET && FRONTEND_URL)
const stripe=shopEnabled ? new Stripe(STRIPE_SECRET_KEY) : null
const catalog=new Map(Object.values(items).flatMap(slot=>Object.entries(slot)).filter(([,item])=>item[1]))
export const checkout=express.Router()

// Grant only authenticated, paid Checkout sessions. The achievement key is unique per account.
export async function fulfill(session) {
  const id=session.metadata?.rgbItem
  const userId=Number(session.metadata?.rgbUser)
  const item=catalog.get(id)
  if (!Number.isSafeInteger(userId) || userId<1 || !item || session.mode!=='payment' ||
      session.payment_status!=='paid' || session.currency!=='usd' || session.amount_total!==item[1]*100) return false
  await pool.query(`INSERT INTO achievements (user_id,achievement_key) VALUES ($1,$2)
    ON CONFLICT (user_id,achievement_key) DO NOTHING`,[userId,'cosmetic:'+id])
  return true
}

export async function stripeWebhook(req,res) {
  if (!stripe) return res.sendStatus(503)
  let event
  try {
    event=stripe.webhooks.constructEvent(req.body,req.headers['stripe-signature'],STRIPE_WEBHOOK_SECRET)
  } catch { return res.sendStatus(400) }
  try {
    if (['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type))
      await fulfill(event.data.object)
    res.sendStatus(200)
  } catch { res.sendStatus(500) }
}

checkout.post('/checkout',verifyToken,async (req,res)=>{
  if (!stripe) return res.sendStatus(503)
  const id=req.body?.id
  const item=catalog.get(id)
  if (!item) return res.sendStatus(400)
  try {
    const {rows}=await pool.query('SELECT achievement_key FROM achievements WHERE user_id=$1',[req.userId])
    if (owns(req.username,rows.map(r=>r.achievement_key),id)) return res.status(409).json({error:'Already owned.'})
    const home=new URL('/',FRONTEND_URL).href
    const session=await stripe.checkout.sessions.create({
      mode:'payment',payment_method_types:['card'],
      metadata:{rgbUser:String(req.userId),rgbItem:id},
      line_items:[{quantity:1,price_data:{currency:'usd',unit_amount:item[1]*100,
        product_data:{name:'RGB Fighters - '+item[0]}}}],
      success_url:home+'?shop={CHECKOUT_SESSION_ID}',cancel_url:home+'?shop=cancel'
    },{idempotencyKey:'rgb-'+req.userId+'-'+id+'-'+Math.floor(Date.now()/600000)})
    res.json({url:session.url})
  } catch { res.status(502).json({error:'Checkout unavailable.'}) }
})

checkout.post('/confirm',verifyToken,async (req,res)=>{
  if (!stripe) return res.sendStatus(503)
  const id=req.body?.session
  if (typeof id!=='string' || !/^cs_(test|live)_[a-zA-Z0-9]+$/.test(id)) return res.sendStatus(400)
  try {
    const session=await stripe.checkout.sessions.retrieve(id)
    if (session.metadata?.rgbUser!==String(req.userId) || !await fulfill(session)) return res.sendStatus(403)
    res.json({ok:true})
  } catch { res.sendStatus(502) }
})
