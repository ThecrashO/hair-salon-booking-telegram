# ဆံပင်ဆိုင် Booking စနစ်နှင့် Telegram အသိပေးချက်

[English](README.md) · **မြန်မာ**

Customer က လွတ်တဲ့အချိန်ကို ရွေးပြီး booking တင်နိုင်ပါတယ်။ ဆိုင်ရှင်က booking တွေကြည့်တာ၊ walk-in ထည့်တာ၊ နားချိန်ပိတ်တာနဲ့ booking ဖျက်တာကို calendar တစ်ခုတည်းမှာ လုပ်နိုင်ပါတယ်။

![Customer က booking တင်၊ calendar မှာ သိမ်း၊ ဆိုင်ရှင်ဆီ Telegram alert ပို့တဲ့ အဆင့်သုံးဆင့်](docs/images/booking-flow.png)

## စနစ်ကို ကြည့်ရန်

ပုံတွေကို app အစစ်မှာ နမူနာဒေတာနဲ့ ရိုက်ထားပါတယ်။

- [Customer booking form](docs/images/customer-booking.png)
- [ဆိုင်ရှင် calendar](docs/images/owner-calendar.png) မှာ ဆိုင်ရှင်က password နဲ့ ဝင်ပြီး ရက်အလိုက် အတည်ပြုပြီးသား booking တွေကို ကြည့်နိုင်ပါတယ်။

## Mac မှာ စမ်းရန်

Node.js 24 သို့မဟုတ် အထက် လိုပါတယ်။ Project folder ထဲက Terminal မှာ အောက်က command ကို run ပါ။ နမူနာ password နေရာမှာ ကိုယ်သတ်မှတ်တဲ့ password ထည့်ပါ။

```sh
SALON_PASSWORD='choose-a-private-password' node server.js
```

- [Customer form](http://127.0.0.1:8787/)
- [ဆိုင်ရှင် calendar](http://127.0.0.1:8787/owner) · Username က `owner` ပါ။
- နမူနာအနေနဲ့ stylist တစ်ယောက်၊ နေ့တိုင်း 09:00–18:00 မြန်မာစံတော်ချိန်၊ ၁၅ မိနစ်ခြား စတင်ချိန်တွေ ရွေးနိုင်ပါတယ်။ ဝန်ဆောင်မှုကြာချိန်နဲ့ ဆိုင်ဖွင့်ချိန်ကို `server.js` မှာ ပြင်နိုင်ပါတယ်။ Form ပေါ်က ဖွင့်ချိန်ကိုလည်း ကိုက်ညီအောင် ပြင်ပါ။

ဆိုင်ရှင် calendar မှာ အနာဂတ်အချိန်တစ်ခု ပိတ်ပြီး customer form မှာ ထပ်နေတဲ့အချိန်တွေ မပေါ်တော့တာ စစ်ပါ။ Booking တစ်ခုတင်ပြီး Calendar မှာ ပေါ်လာတာနဲ့ ဖျက်လိုက်တဲ့အခါ အချိန်ပြန်လွတ်လာတာကို စမ်းနိုင်ပါတယ်။

## Telegram ချိတ်ရန်

1. [n8n workflow JSON](telegram-workflow.json) ကို n8n မှာ import လုပ်ပါ။
2. **Booking Webhook** node မှာ **Header Auth** credential ထည့်ပါ။ Header name က `X-Salon-Webhook-Key` ဖြစ်ပြီး value မှာ သီးသန့်ထုတ်ထားတဲ့ secret ထည့်ပါ။
3. **Send Telegram Alert** node မှာ bot credential နဲ့ ဆိုင်ရှင်ရဲ့ chat ID ကို ထည့်ပါ။ Bot ကို ပထမဆုံး message ပို့ထားပါ၊ group သုံးမယ်ဆိုရင် bot ကို အဲဒီ group ထဲ ထည့်ပါ။
4. Workflow ကို publish လုပ်ပြီး **Production URL** ကို `SALON_N8N_WEBHOOK_URL` မှာ ထည့်ပါ။ Header Auth secret ကို `SALON_N8N_WEBHOOK_SECRET` မှာ ထည့်ပါ။
5. App ပြန်ဖွင့်ပြီး နမူနာ booking တင်ပါ။ Alert မှာ booking ID၊ ဝန်ဆောင်မှု၊ ရက်နဲ့ မြန်မာစံတော်ချိန် ပါပါတယ်။ Customer နာမည်နဲ့ ဖုန်းနံပါတ်က ဆိုင်ရှင် calendar ထဲမှာ ရှိပါတယ်။

Internet ပြတ်တာလို ယာယီအမှားဖြစ်ရင် ၅ စက္ကန့်နဲ့ ၃၀ စက္ကန့်အကြာမှာ ပြန်ကြိုးစားပါတယ်။ ပို့မရသေးရင် calendar မှာ **ပို့မရပါ** လို့ မြင်ရပြီး **ပြန်ပို့ရန်** နှိပ်နိုင်ပါတယ်။ Booking က calendar ထဲမှာ သိမ်းပြီးသား ဖြစ်ပါတယ်။ Telegram က လက်ခံပြီး n8n response နောက်ကျခဲ့ရင် နောက်တစ်ကြိမ် alert ထပ်ရောက်နိုင်ပါတယ်။ Booking ID နဲ့ စစ်ကြည့်နိုင်ပါတယ်။

## တကယ်အသုံးပြုဖို့

SQLite database ကို အမြဲတမ်းသိမ်းနိုင်တဲ့ disk ပေါ်မှာ `SALON_DB` နဲ့ သတ်မှတ်ပါ။ Backup လုပ်ထားပြီး public link အတွက် reverse proxy မှာ HTTPS သုံးပါ။ GitHub တင်တဲ့အခါ bot token၊ webhook secret၊ `.env` နဲ့ booking database ကို ထည့်စရာ မလိုပါဘူး။
