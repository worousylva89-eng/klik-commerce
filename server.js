async function notifyMessagePush(conversationId,senderRole){if(!pushReady())return;try{const d=(await pool.query('select c.shop_id,c.id,s.slug,s.name from klik_conversations c join klik_shops s on s.id=c.shop_id where c.id=$1',[conversationId])).rows[0];if(!d)return;const target=senderRole==='buyer'?'seller':'buyer',subs=(await pool.query('select id,endpoint,p256dh,auth from klik_push_subscriptions where role=$1 and shop_id=$2 and ($1<>'buyer' or conversation_id=$3)',[target,d.shop_id,d.id])).rows;const payload=JSON.stringify({title:'KLIK · Nouveau message',body:target==='seller'?'Un acheteur vous a envoyé un message.':'Le vendeur vous a répondu.',url:target==='seller'?'/?messages=1&conversation='+d.id:'/s/'+encodeURIComponent(d.slug)+'?chat='+d.id});await Promise.allSettled(subs.map(async x=>{try{await webPush.sendNotification({endpoint:x.endpoint,keys:{p256dh:x.p256dh,auth:x.auth}},payload,{TTL:60,urgency:'high'})}catch(e){if(e.statusCode===404||e.statusCode===410)await pool.query('delete from klik_push_subscriptions where id=$1',[x.id]);else console.error('push send failed',e.statusCode||e.message)}}))}catch(e){console.error('push notification error',e.message)}}async function notifyMessagePush(conversationId,senderRole){
 if(!pushReady())return;
 try{
  const result=await pool.query('select c.shop_id,c.id,s.slug from klik_conversations c join klik_shops s on s.id=c.shop_id where c.id=$1',[conversationId]);
  if(!result.rowCount)return;
  const d=result.rows[0],target=senderRole==='buyer'?'seller':'buyer';
  const subscriptions=await pool.query('select id,endpoint,p256dh,auth from klik_push_subscriptions where role=$1 and shop_id=$2 and ($1<>'buyer' or conversation_id=$3)',[target,d.shop_id,d.id]);
  const href=target==='seller'? '/?messages=1&conversation='+d.id : '/s/'+encodeURIComponent(d.slug)+'?chat='+d.id;
  const payload=JSON.stringify({title:'KLIK · Nouveau message',body:target==='seller'?'Un acheteur vous a envoyé un message.':'Le vendeur vous a répondu.',url:href});
  for(const sub of subscriptions.rows){
   try{await webPush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},payload,{TTL:60,urgency:'high'})}
   catch(e){if(e.statusCode===404||e.statusCode===410)await pool.query('delete from klik_push_subscriptions where id=$1',[sub.id]);else console.error('push send failed',e.statusCode||e.message)}
  }
 }catch(e){console.error('push notification error',e.message)}
}