// Which index / sector each stock belongs to, shown as tags on the cards.
// "n50": in the Nifty 50 (as of the 30 Sep 2026 rejig: BSE in, Wipro out). Check NSE's
// index review each March and September. "s": the company's sector. Keys match /api/indices.
window.STOCK_INFO = (() => {
  const S = {
    bank: "Bank", it: "IT", metal: "Metal", auto: "Auto", pharma: "Pharma", fmcg: "FMCG", energy: "Energy",
    fin: "Fin Service", realty: "Realty", cement: "Cement", capgoods: "Capital Goods", consumer: "Consumer",
    health: "Healthcare", telecom: "Telecom", infra: "Infra", defence: "Defence", chem: "Chemicals",
    internet: "Internet", aviation: "Aviation", services: "Services",
  };
  const N50 = "RELIANCE TCS HDFCBANK ICICIBANK INFY BHARTIARTL ITC SBIN LT HINDUNILVR KOTAKBANK AXISBANK BAJFINANCE MARUTI ASIANPAINT HCLTECH SUNPHARMA TITAN ULTRACEMCO NTPC POWERGRID ONGC TATASTEEL M&M NESTLEIND ADANIENT ADANIPORTS JSWSTEEL COALINDIA BAJAJFINSV HDFCLIFE SBILIFE GRASIM TECHM HINDALCO DRREDDY CIPLA EICHERMOT APOLLOHOSP BAJAJ-AUTO TATACONSUM SHRIRAMFIN TRENT BEL INDIGO ETERNAL BSE JIOFIN MAXHEALTH TMPV".split(" ");
  const BY_SECTOR = {
    bank: "HDFCBANK ICICIBANK SBIN KOTAKBANK AXISBANK INDUSINDBK BANKBARODA PNB CANBK IDFCFIRSTB FEDERALBNK AUBANK",
    it: "TCS INFY HCLTECH WIPRO TECHM LTIM PERSISTENT COFORGE MPHASIS TATAELXSI",
    metal: "TATASTEEL JSWSTEEL HINDALCO ADANIENT VEDL JINDALSTEL SAIL NMDC",
    auto: "MARUTI M&M EICHERMOT HEROMOTOCO BAJAJ-AUTO TVSMOTOR MOTHERSON ASHOKLEY TMPV",
    pharma: "SUNPHARMA DRREDDY CIPLA DIVISLAB ZYDUSLIFE TORNTPHARM LUPIN AUROPHARMA",
    fmcg: "ITC HINDUNILVR NESTLEIND BRITANNIA TATACONSUM GODREJCP DABUR COLPAL MARICO",
    energy: "RELIANCE NTPC POWERGRID ONGC COALINDIA BPCL IOC GAIL TATAPOWER ADANIPOWER PETRONET",
    fin: "BAJFINANCE BAJAJFINSV HDFCLIFE SBILIFE SHRIRAMFIN CHOLAFIN RECLTD PFC IRFC MUTHOOTFIN ICICIGI HDFCAMC LICHSGFIN BSE CDSL JIOFIN",
    realty: "DLF", cement: "ULTRACEMCO GRASIM AMBUJACEM",
    capgoods: "LT SIEMENS BHEL POLYCAB ABB CUMMINSIND", defence: "BEL HAL",
    consumer: "ASIANPAINT TITAN TRENT HAVELLS DMART VOLTAS DIXON", health: "APOLLOHOSP MAXHEALTH",
    telecom: "BHARTIARTL INDUSTOWER", infra: "ADANIPORTS", chem: "PIDILITIND", internet: "ETERNAL NAUKRI",
    aviation: "INDIGO", services: "IRCTC CONCOR",
  };
  const PSU_BANKS = ["SBIN", "BANKBARODA", "PNB", "CANBK"];
  const info = {};
  for (const [k, syms] of Object.entries(BY_SECTOR))
    for (const sym of syms.split(" ")) info[sym] = { sector: S[k], key: k, n50: N50.includes(sym), psuBank: PSU_BANKS.includes(sym) };
  return info;
})();
