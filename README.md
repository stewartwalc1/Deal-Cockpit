# RFP-Response-Accelerator
This application is to speed up the FRP responses on the BD team

## Tests

Unit tests cover the logic that breaks quietly when the orchestrations change:
the Sign-Off lever maths, the Triage re-run merge and gap count, client
template totals and hand-off, rate card reading, and the client workbook reader.

```
npm test             # run once
npm run test:watch   # re-run on every save
```

Test data in `tests/fixtures` is invented. Never commit real client files or run
exports there: this repository may be public.
