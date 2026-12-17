// NSE weekday trading holidays. Used by the app AND scripts/screener.py, so keep the object valid JSON.
// 2026: NSE circular NSE/NMFTM/71897. 2027: fixed-date holidays only; add the rest from NSE's
// official 2027 circular (festival dates such as Holi, Eid and Diwali were not confirmed on 18 Dec 2026).
window.NSE_HOLIDAYS = {
  "2026-01-26": "Republic Day",
  "2026-03-03": "Holi",
  "2026-03-26": "Ram Navami",
  "2026-03-31": "Mahavir Jayanti",
  "2026-04-03": "Good Friday",
  "2026-04-14": "Ambedkar Jayanti",
  "2026-05-01": "Maharashtra Day",
  "2026-05-28": "Bakri Id",
  "2026-06-26": "Muharram",
  "2026-09-14": "Ganesh Chaturthi",
  "2026-10-02": "Gandhi Jayanti",
  "2026-10-20": "Dussehra",
  "2026-11-10": "Diwali Balipratipada",
  "2026-11-24": "Guru Nanak Jayanti",
  "2026-12-25": "Christmas",
  "2027-01-26": "Republic Day",
  "2027-03-26": "Good Friday",
  "2027-04-14": "Ambedkar Jayanti"
};
