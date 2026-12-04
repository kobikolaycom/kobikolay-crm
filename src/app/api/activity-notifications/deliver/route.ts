import { handleCallback } from "@vercel/queue";
import { processActivityNotification, queueActivityNotification } from "@/services/activity-notifications";

export const maxDuration=120;
const receive=handleCallback<{id:string}>(async message=>{
  if(typeof message?.id!=="string"||!/^[a-zA-Z0-9_-]{1,100}$/.test(message.id))return;
  const delay=await processActivityNotification(message.id);
  if(delay!==null)await queueActivityNotification(message.id,delay);
});

export function POST(request:Request) { return receive(request); }
