# Hair Salon Booking System with Telegram Alerts

**English** · [မြန်မာ](README.my.md)

The project provides a customer booking form and a password-protected salon calendar backed by SQLite. Node.js 24 or later is required.


## How booking works

![Customer chooses an available time, the salon calendar saves the booking, and the owner gets a Telegram alert](docs/images/booking-flow.png)

## Screenshots

The screenshots below show the running app with fictional booking data.

### Customer booking form

![Customer booking form with a selected date, service, and available time](docs/images/customer-booking.png)

### Owner calendar

The owner signs in to view each day’s confirmed bookings, add walk-ins, block time, or cancel an appointment.

![Owner calendar showing a sample appointment, time blocking, and walk-in booking](docs/images/owner-calendar.png)

## Run locally

```sh
SALON_PASSWORD='choose-a-private-password' node server.js
```

- Customer form: http://127.0.0.1:8787/
- Owner calendar: http://127.0.0.1:8787/owner (username: `owner`)
- Default: one stylist, every day from 09:00 to 18:00 Yangon time, in 15-minute increments.
- Edit service durations and opening hours in `server.js`. Keep the UI's displayed hours in sync.
- Use a persistent volume for `SALON_DB` and terminate HTTPS at a reverse proxy for production. Back up the SQLite database. Do not commit credentials or the database.

To check the flow, block a future time from the owner page, then verify the public form excludes every overlapping start. Submit a valid booking, verify it appears under that date, and remove it to make the time available again.

## Telegram booking alerts

1. Import `telegram-workflow.json` into n8n.
2. In **Booking Webhook**, select or create a Header Auth credential. Use header name `X-Salon-Webhook-Key` and a randomly generated secret as its value.
3. In **Send Telegram Alert**, select the salon's Telegram bot credential and enter the owner's chat ID. Start a chat with the bot first, or add it to the intended group.
4. Publish the workflow and copy the webhook's **Production URL**. Configure the app with `SALON_N8N_WEBHOOK_URL` and `SALON_N8N_WEBHOOK_SECRET`. Use the exact Header Auth secret from step 2. Keep both the webhook secret and the bot token out of Git.
5. Restart the app and submit a sample booking. The alert includes the booking ID, service, and Yangon date and time. Customer names and phone numbers stay in the salon calendar.

The booking and its Telegram alert are saved together in SQLite. Text in the owner calendar shows whether the alert is pending, sent, or failed. Temporary failures (network errors, timeouts, 408, 429 and 5xx) retry after 5 and 30 seconds. Other HTTP errors fail immediately, so you can correct credentials or configuration and click **ပြန်ပို့ရန်** on the failed alert. The queue resumes after restart when using a persistent database. Booking and availability remain available while alerts retry.

The alert includes a booking ID so staff can recognize duplicate alerts if Telegram accepted a message but n8n's response timed out. Cancelling a booking removes its queued alert. An alert already being sent may still arrive.

For GitHub, put the contents of this folder at the root of a new repository. The SQLite database and local environment file are ignored.
