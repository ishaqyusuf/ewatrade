# Android Data safety answers — 30 November 2026

Play Console Data safety form for `com.ewatrade.app`, paid launch (Google Play
subscriptions on). Built from the [7 November privacy review](android-safety-privacy-review-2026-11-07.md)
inventory and current source. The owner confirmed these answers on 30 November 2026.
Entered in Play Console by CSV import and saved on 30 November 2026; it is sent to Google with the next review submission.

## Overview answers

| Question | Answer |
| --- | --- |
| Collects or shares required user data | Yes |
| All user data encrypted in transit | Yes. API, storage and provider calls use HTTPS; the generated Android config refuses cleartext traffic. |
| Account creation methods | Username and password; Username and other authentication; OAuth (Google sign-in) |
| Account deletion link | https://www.ewatrade.com/delete-account (also available in the app) |
| Users can request deletion of some data without deleting the account | No |
| Data shared with third parties | None. Hosting, email, AI and moderation providers act as service providers; merchant↔customer transfers are user-initiated. |
| Committed to Play Families policy / independent security review | No / No |

## Data types collected

All collected data is linked to the user's account, is not used for advertising or
marketing, and is not processed ephemerally unless stated.

| Category | Data type | Required / optional | Purposes |
| --- | --- | --- | --- |
| Personal info | Name | Required | App functionality, Account management |
| Personal info | Email address | Required | App functionality, Account management, Fraud prevention/security |
| Personal info | User IDs | Required | App functionality, Account management, Analytics, Fraud prevention/security |
| Personal info | Phone number | Optional | App functionality, Account management |
| Personal info | Address | Optional | App functionality (manually entered business and customer addresses) |
| Personal info | Other info | Required | App functionality, Account management (age range declaration) |
| Financial info | Purchase history | Optional | App functionality, Account management (Google Play subscription status; merchant orders) |
| Financial info | Other financial info | Optional | App functionality (merchant ledger and manual bank details shown to customers) |
| Messages | Other in-app messages | Optional | App functionality, Fraud prevention/security (Store chat, assistant, reports) |
| Photos and videos | Photos | Optional | App functionality (catalog images, attachments) |
| Photos and videos | Videos | Optional | App functionality (attachments) |
| Audio | Voice or sound recordings | Optional | App functionality (assistant voice input) |
| Files and docs | Files and docs | Optional | App functionality (documents and receipts) |
| Contacts | Contacts | Optional | App functionality (single picked contact for a sale) |
| App activity | App interactions | Required | Analytics |
| App activity | In-app search history | Optional | App functionality |
| App activity | Other user-generated content | Optional | App functionality (catalog, store and service content) |
| App info and performance | Diagnostics | Required | App functionality, Analytics |
| Device or other IDs | Device or other IDs | Required | App functionality, Fraud prevention/security, Analytics (installation and push tokens) |

Not collected: Location (all location permissions blocked; addresses are typed),
Health and fitness, Web browsing, Calendar, Installed apps, Crash logs (Sentry off
in Production), User payment info (Google Play handles card details), Race/ethnicity,
political or religious beliefs, sexual orientation, SMS, Emails, Music files.
