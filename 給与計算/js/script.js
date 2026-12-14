const STORAGE_KEY="shift_calc_10th_ok";
const nthW=(y,m,w,n)=>1+((w-new Date(y,m-1,1).getDay()+7)%7)+(n-1)*7;
const vEq=y=>Math.floor(20.8431+.242194*(y-1980)-Math.floor((y-1980)/4));
const aEq=y=>Math.floor(23.2488+.242194*(y-1980)-Math.floor((y-1980)/4));
const iso=(y,m,d)=>`${y}-${String(m).padStart(2,"0")}-${String(d).padStart(2,"0")}`;

const now = new Date();
const tY = now.getFullYear();
const tM = now.getMonth() + 1;
const tD = now.getDate();
const todayIso = iso(tY, tM, tD);

function normalizeClosingDay(v){
    if (v === 0 || v === "0" || v === "end") return 31;
    const n = parseInt(v, 10);
    if (isNaN(n) || n < 1 || n > 31) return 10;
    return n;
}

function normalizeStepMin(v){
    const n = parseInt(v, 10);
    if ([1, 5, 10, 15, 30].includes(n)) return n;
    if (!isNaN(n) && n >= 1 && n <= 60) return n;
    return 10;
}

function getInitialPeriod(closingDay = 10){
    const cd = normalizeClosingDay(closingDay);
    const dim = new Date(tY, tM, 0).getDate();
    const effCd = Math.min(cd, dim);
    let m = tD >= effCd + 1 ? tM + 1 : tM;
    let y = tY;
    if (m > 12) {
        m = 1;
        y += 1;
    }
    return { year: y, month: m };
}

const DEF = {
    year: tY,
    month: tM,
    closingDay: 10,
    stepMin: 10,
    rates: { weekday: 1220, holiday: 1320, special: 1420 },
    periodRates: {},
    specialRanges: [],
    entries: {},
    periodManuals: {},
    rateMode: "auto",
    fixedRate: 4.8,
    deductions: [{ id: "d1", name: "差引項目A", amount: 0 }]
};

const CAT_KEYS = ["weekday", "holiday", "special"];
const CAT_SHORT = { weekday: "w", holiday: "h", special: "s" };

function normalizeCatKey(raw){
    if (!raw) return null;
    if (raw === "w" || raw === "weekday") return "weekday";
    if (raw === "h" || raw === "holiday") return "holiday";
    if (raw === "s" || raw === "special") return "special";
    return null;
}

// "YYYY-MM-DD" <-> "YYMMDD"
function packDateKey(isoStr){
    const m = String(isoStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(isoStr);
    const yy = m[1].slice(2);
    return `${yy}${m[2]}${m[3]}`;
}

function unpackDateKey(k){
    const s = String(k).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    if (/^\d{6}$/.test(s)) {
        const yy = +s.slice(0, 2);
        const yyyy = yy >= 70 ? 1900 + yy : 2000 + yy;
        return `${yyyy}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
    }
    if (/^\d{8}$/.test(s)) {
        return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
    }
    return s;
}

// "YYYY-M" <-> "YYMM"
function packPeriodKey(pk){
    const m = String(pk).match(/^(\d{4})-(\d{1,2})$/);
    if (!m) return String(pk);
    return `${m[1].slice(2)}${String(+m[2]).padStart(2, "0")}`;
}

function unpackPeriodKey(k){
    const s = String(k).trim();
    const m1 = s.match(/^(\d{4})-(\d{1,2})$/);
    if (m1) return `${m1[1]}-${+m1[2]}`;
    if (/^\d{4}$/.test(s)) {
        const yy = +s.slice(0, 2);
        const yyyy = yy >= 70 ? 1900 + yy : 2000 + yy;
        return `${yyyy}-${+s.slice(2, 4)}`;
    }
    if (/^\d{6}$/.test(s)) {
        return `${s.slice(0, 4)}-${+s.slice(4, 6)}`;
    }
    return s;
}

function trimZeroTail(arr){
    const copy = arr.slice();
    while (copy.length > 0 && !copy[copy.length - 1]) copy.pop();
    return copy;
}

function getEffectiveRates(st, y = st.year, m = st.month){
    const base = {
        weekday: +(st.rates && st.rates.weekday) || 0,
        holiday: +(st.rates && st.rates.holiday) || 0,
        special: +(st.rates && st.rates.special) || 0
    };
    const pk = `${y}-${m}`;
    const pr = st.periodRates && st.periodRates[pk];
    if (!pr || typeof pr !== "object") return base;
    const pick = (k) => {
        const sk = CAT_SHORT[k];
        const raw = pr[k] !== undefined && pr[k] !== null ? pr[k] : pr[sk];
        return raw !== undefined && raw !== null ? Math.max(0, +raw || 0) : base[k];
    };
    return {
        weekday: pick("weekday"),
        holiday: pick("holiday"),
        special: pick("special")
    };
}

function hasCustomPeriodRate(st, y = st.year, m = st.month){
    const pk = `${y}-${m}`;
    const pr = st.periodRates && st.periodRates[pk];
    if (!pr || typeof pr !== "object") return false;
    const base = {
        weekday: +(st.rates && st.rates.weekday) || 0,
        holiday: +(st.rates && st.rates.holiday) || 0,
        special: +(st.rates && st.rates.special) || 0
    };
    return CAT_KEYS.some(k => {
        const sk = CAT_SHORT[k];
        const raw = pr[k] !== undefined && pr[k] !== null ? pr[k] : pr[sk];
        return raw !== undefined && raw !== null && Math.max(0, +raw || 0) !== base[k];
    });
}

function setPeriodRateValue(st, y, m, catKey, val){
    if (!st.periodRates || typeof st.periodRates !== "object") st.periodRates = {};
    const pk = `${y}-${m}`;
    const eff = getEffectiveRates(st, y, m);
    const nextVal = Math.max(0, parseInt(String(val).replace(/\D/g, ""), 10) || 0);
    const next = {
        weekday: eff.weekday,
        holiday: eff.holiday,
        special: eff.special,
        [catKey]: nextVal
    };
    const base = {
        weekday: +(st.rates && st.rates.weekday) || 0,
        holiday: +(st.rates && st.rates.holiday) || 0,
        special: +(st.rates && st.rates.special) || 0
    };
    const diff = {};
    let hasDiff = false;
    CAT_KEYS.forEach(k => {
        if (next[k] !== base[k]) {
            diff[CAT_SHORT[k]] = next[k];
            hasDiff = true;
        }
    });
    if (hasDiff) st.periodRates[pk] = diff;
    else delete st.periodRates[pk];
}

function compactState(st){
    const n = normalizeState(st);
    const baseRates = {
        weekday: Math.max(0, +n.rates.weekday || 0),
        holiday: Math.max(0, +n.rates.holiday || 0),
        special: Math.max(0, +n.rates.special || 0)
    };

    const compactPeriodRates = {};
    if (n.periodRates && typeof n.periodRates === "object") {
        Object.entries(n.periodRates).forEach(([pk, pr]) => {
            if (!pr || typeof pr !== "object") return;
            const diff = {};
            CAT_KEYS.forEach(k => {
                const sk = CAT_SHORT[k];
                const raw = pr[k] !== undefined && pr[k] !== null ? pr[k] : pr[sk];
                if (raw !== undefined && raw !== null) {
                    const v = Math.max(0, +raw || 0);
                    if (v !== baseRates[k]) diff[sk] = v;
                }
            });
            if (Object.keys(diff).length > 0) {
                compactPeriodRates[packPeriodKey(pk)] = diff;
            }
        });
    }

    const compactEntries = {};
    if (n.entries && typeof n.entries === "object") {
        Object.entries(n.entries).forEach(([dateKey, ent]) => {
            if (!ent || typeof ent !== "object") return;
            const startVal = ent.start ? String(ent.start) : "";
            const endVal = ent.end ? String(ent.end) : "";
            const breakMin = ent.breakMin !== undefined && ent.breakMin !== null ? Math.max(0, +ent.breakMin || 0) : 60;
            const overrideType = normalizeCatKey(ent.overrideType);
            if (!startVal && !endVal && !overrideType) return;

            const timeRange = (startVal || endVal) ? `${startVal}-${endVal}` : "";
            const parts = [timeRange];
            if (overrideType) {
                parts.push(breakMin !== 60 ? String(breakMin) : "");
                parts.push(CAT_SHORT[overrideType]);
            } else if (breakMin !== 60) {
                parts.push(String(breakMin));
            }
            compactEntries[packDateKey(dateKey)] = parts.join(",");
        });
    }

    const compactManuals = {};
    if (n.periodManuals && typeof n.periodManuals === "object") {
        Object.entries(n.periodManuals).forEach(([pk, pm]) => {
            if (!pm || typeof pm !== "object") return;
            const daysVal = Math.max(0, parseInt(pm.days, 10) || 0);
            const catArrs = CAT_KEYS.map(k => {
                const sk = CAT_SHORT[k];
                const src = (pm[k] && typeof pm[k] === "object") ? pm[k] : ((pm[sk] && typeof pm[sk] === "object") ? pm[sk] : {});
                return trimZeroTail([
                    Math.max(0, +src.w || 0),
                    Math.max(0, +src.o || 0),
                    Math.max(0, +src.n || 0)
                ]);
            });
            const hasCat = catArrs.some(a => a.length > 0);
            if (daysVal > 0 || hasCat) {
                const row = [daysVal, ...catArrs];
                while (row.length > 1 && Array.isArray(row[row.length - 1]) && row[row.length - 1].length === 0) {
                    row.pop();
                }
                compactManuals[packPeriodKey(pk)] = row;
            }
        });
    }

    const compactRanges = (n.specialRanges || []).map(r => [
        +r.startMonth,
        +r.startDay,
        +r.endMonth,
        +r.endDay
    ]);

    const compactDeductions = (n.deductions || []).filter(d => {
        const amt = Math.max(0, +d.amount || 0);
        return !(d.name === "差引項目A" && amt === 0);
    }).map(d => [
        String(d.name || "差引項目"),
        Math.max(0, +d.amount || 0)
    ]);

    const out = {};
    if (n.year !== tY) out.y = n.year;
    if (n.month !== tM) out.m = n.month;
    if (n.closingDay !== 10) out.cd = n.closingDay;
    if (n.stepMin !== 10) out.sm = n.stepMin;
    if (baseRates.weekday !== 1220 || baseRates.holiday !== 1320 || baseRates.special !== 1420) {
        const rShort = {};
        if (baseRates.weekday !== 1220) rShort.w = baseRates.weekday;
        if (baseRates.holiday !== 1320) rShort.h = baseRates.holiday;
        if (baseRates.special !== 1420) rShort.s = baseRates.special;
        out.rates = rShort;
    }
    if (Object.keys(compactPeriodRates).length > 0) out.pr = compactPeriodRates;
    if (compactRanges.length > 0) out.sr = compactRanges;
    if (Object.keys(compactEntries).length > 0) out.e = compactEntries;
    if (Object.keys(compactManuals).length > 0) out.pm = compactManuals;
    if (n.rateMode !== "auto") out.rm = n.rateMode;
    if (+n.fixedRate !== 4.8) out.fr = +n.fixedRate;
    if (compactDeductions.length > 0) out.dd = compactDeductions;

    return out;
}

const serializeCompactJson = (st) => JSON.stringify(compactState(st));

const hCache={};

function isHol(y,m,d){
    if(!hCache[y]){
        const s=new Set("1-1,2-11,2-23,4-29,5-3,5-4,5-5,8-11,11-3,11-23".split(",").map(x=>{const p=x.split("-");return iso(y,+p.at(0),+p.at(1));}));
        s.add(iso(y,1,nthW(y,1,1,2)));s.add(iso(y,3,vEq(y)));s.add(iso(y,7,nthW(y,7,1,3)));
        s.add(iso(y,9,nthW(y,9,1,3)));s.add(iso(y,9,aEq(y)));s.add(iso(y,10,nthW(y,10,1,2)));
        const f=new Set(s);
        s.forEach(k=>{const p=k.split("-").map(Number);if(new Date(p.at(0),p.at(1)-1,p.at(2)).getDay()===0){let n=new Date(p.at(0),p.at(1)-1,p.at(2)+1);while(f.has(iso(n.getFullYear(),n.getMonth()+1,n.getDate())))n.setDate(n.getDate()+1);f.add(iso(n.getFullYear(),n.getMonth()+1,n.getDate()));}});
        for(let mm=1;mm<=12;mm++){const dm=new Date(y,mm,0).getDate();for(let dd=1;dd<=dm;dd++){const c=iso(y,mm,dd);if(!f.has(c)){const p=new Date(y,mm-1,dd-1),n=new Date(y,mm-1,dd+1);if(f.has(iso(p.getFullYear(),p.getMonth()+1,p.getDate()))&&f.has(iso(n.getFullYear(),n.getMonth()+1,n.getDate())))f.add(c);}}}
        hCache[y]=f;
    }
    return hCache[y].has(iso(y,m,d));
}

function dayInfo(y,m,d,ent,rs){
    const dow=new Date(y,m-1,d).getDay(),hol=isHol(y,m,d),md=m*100+d;
    const sp=rs.some(r=>{const s=+r.startMonth*100+ +r.startDay,e=+r.endMonth*100+ +r.endDay;return s&&e&&(s<=e?md>=s&&md<=e:md>=s||md<=e);});
    const auto=sp?"special":(dow===0||dow===6||hol)?"holiday":"weekday";
    const app=ent&&ent.overrideType?ent.overrideType:auto;
    return{dow,hol,app,spBadge:app==="special",holBadge:hol&&app!=="special"};
}

function toMin(s){if(!s)return null;const m=s.trim().match(/^(\d{1,2}):(\d{2})$/);if(!m)return null;const h=+m.at(1),mm=+m.at(2);return(h>=0&&h<=29&&mm>=0&&mm<=59)?h*60+mm:null;}

function normTime(r){
    if(!r)return"";const s=r.trim().replace(/[：．.]/g,":");
    if(s.includes(":")){const p=s.split(":").map(Number);return(!isNaN(p.at(0))&&!isNaN(p.at(1))&&p.at(0)>=0&&p.at(0)<=29&&p.at(1)>=0&&p.at(1)<=59)?`${p.at(0)}:${String(p.at(1)).padStart(2,"0")}`:"";}
    const g=s.replace(/\D/g,"");
    if(g.length===3){const h=+g.at(0),m=+g.slice(1);return m<=59?`${h}:${String(m).padStart(2,"0")}`:"";}
    if(g.length===4){const h=+g.slice(0,2),m=+g.slice(2);return(h<=29&&m<=59)?`${h}:${String(m).padStart(2,"0")}`:"";}
    return"";
}

const fmtM=m=>`${Math.floor(Math.max(0,m)/60)}:${String(Math.max(0,m)%60).padStart(2,"0")}`;

function parseDurMin(raw){
    if(raw===undefined||raw===null)return 0;
    const s=String(raw).trim().replace(/[：．.]/g,":");
    if(!s)return 0;
    if(s.includes(":")){
        const p=s.split(":").map(Number);
        if(!isNaN(p[0])&&!isNaN(p[1])&&p[0]>=0&&p[1]>=0&&p[1]<=59)return p[0]*60+p[1];
        return 0;
    }
    const g=s.replace(/\D/g,"");
    if(!g)return 0;
    if(g.length>=3){
        const h=parseInt(g.slice(0,-2),10);
        const m=parseInt(g.slice(-2),10);
        if(!isNaN(h)&&!isNaN(m)&&m<=59)return h*60+m;
        return 0;
    }
    const n=parseInt(g,10);
    return isNaN(n)?0:Math.max(0,n);
}

function calcDay(ent, rate, stepMin = 10) {
    if (!ent || !ent.start || !ent.end) return { valid: false, workMin: 0, overMin: 0, nightMin: 0, amount: 0 };
    const st = toMin(ent.start);
    let en = toMin(ent.end);
    if (st === null || en === null) return { valid: false, workMin: 0, overMin: 0, nightMin: 0, amount: 0 };
    if (en <= st) en += 1440;
    const step = normalizeStepMin(stepMin);
    const span = en - st, brk = Math.max(0, +ent.breakMin || 0), work = Math.floor(Math.max(0, span - brk) / step) * step;
    if (work <= 0) return { valid: false, workMin: 0, overMin: 0, nightMin: 0, amount: 0 };
    let rn = 0;
    "0-300,1320-1740,2760-3180".split(",").forEach(t => {
        const b = t.split("-").map(Number), x = Math.max(st, b.at(0)), z = Math.min(en, b.at(1));
        if (z > x) rn += z - x;
    });
    const nMin = Math.min(work, Math.floor(rn / step) * step);
    const oMin = Math.max(0, work - 480);
    const amt = Math.ceil(Number(((work / 60) * rate + (oMin / 60) * rate * .25 + (nMin / 60) * rate * .25).toFixed(6)));
    return { valid: true, workMin: work, overMin: oMin, nightMin: nMin, amount: amt };
}

function calcAuto(b){
    if(b<=0)return 0;if(b>=76000&&b<77000)return 2436;if(b<111000)return Math.floor(b*.03063);
    let res=4000;"111000:4000,113000:4100,117000:4200,121000:4300,123000:4400,125000:5100,127000:5300,129000:5500,131000:5700,133000:5900,135000:6200,137000:6500,139000:6800,141000:7000,143000:7400,145000:7700,147000:8000,149000:8300,151000:8600,153000:8900,155000:9200,157000:9500,159000:9800,161000:10100,163000:10400,165000:10700,167000:11000,169000:11300".split(",").forEach(s=>{const p=s.split(":");if(b>=+p.at(0))res=+p.at(1);});
    if(b<=170999)return res;return b<=199999?11600+Math.floor((b-171000)/2000)*350:Math.floor(b*.1021);
}

function pDates(y,m,closingDay=10){
    const cd=normalizeClosingDay(closingDay);
    const py=m===1?y-1:y,pm=m===1?12:m-1;
    const prevDim=new Date(py,pm,0).getDate();
    const curDim=new Date(y,m,0).getDate();
    const endD=Math.min(cd,curDim);
    const prevEffCd=Math.min(cd,prevDim);
    const a=[];
    if(prevEffCd<prevDim){
        for(let d=prevEffCd+1;d<=prevDim;d++)a.push({y:py,m:pm,d,iso:iso(py,pm,d)});
    }
    for(let d=1;d<=endD;d++)a.push({y,m,d,iso:iso(y,m,d)});
    return a;
}

function periodKeyOfIso(dateIso,closingDay=10){
    const p=dateIso.split("-").map(Number);
    const dy=p.at(0),dm=p.at(1),dd=p.at(2);
    const cd=normalizeClosingDay(closingDay);
    const dim=new Date(dy,dm,0).getDate();
    const effCd=Math.min(cd,dim);
    let py=dy,pm=dm;
    if(dd>=effCd+1){
        pm++;
        if(pm>12){pm=1;py++;}
    }
    return `${py}-${pm}`;
}

function sumPeriod(y, m, st) {
    const cd = normalizeClosingDay(st.closingDay);
    const step = normalizeStepMin(st.stepMin);
    const effRates = getEffectiveRates(st, y, m);
    const dates = pDates(y, m, cd), cats = { weekday: { l: "平日", c: 0, w: 0, o: 0, n: 0, t: 0 }, holiday: { l: "土日祝", c: 0, w: 0, o: 0, n: 0, t: 0 }, special: { l: "特異日", c: 0, w: 0, o: 0, n: 0, t: 0 } };
    dates.forEach(it => { const e = st.entries[it.iso], inf = dayInfo(it.y, it.m, it.d, e, st.specialRanges), dm = calcDay(e, +effRates[inf.app] || 0, step); if (dm.valid) { const c = cats[inf.app]; c.c++; c.w += dm.workMin; c.o += dm.overMin; c.n += dm.nightMin; } });
    const pm = (st.periodManuals && st.periodManuals[`${y}-${m}`]) || null;
    let mDays = 0;
    if (pm) {
        mDays = Math.max(0, parseInt(pm.days, 10) || 0);
        ["weekday", "holiday", "special"].forEach(k => {
            if (pm[k]) {
                cats[k].w += Math.max(0, +pm[k].w || 0);
                cats[k].o += Math.max(0, +pm[k].o || 0);
                cats[k].n += Math.max(0, +pm[k].n || 0);
            }
        });
    }
    "weekday,holiday,special".split(",").forEach(k => {
        const c = cats[k], r = +effRates[k] || 0;
        const baseAmt = Math.ceil(Number(((c.w / 60) * r).toFixed(6)));
        const overAmt = Math.ceil(Number(((c.o / 60) * r * 1.25).toFixed(6)));
        const nightAmt = Math.ceil(Number(((c.n / 60) * r * 1.25).toFixed(6)));
        c.t = (c.w + c.o + c.n) > 0 ? (baseAmt + overAmt + nightAmt) : 0;
    });
    const tc = cats.weekday.c + cats.holiday.c + cats.special.c + mDays, tw = cats.weekday.w + cats.holiday.w + cats.special.w, to = cats.weekday.o + cats.holiday.o + cats.special.o, tn = cats.weekday.n + cats.holiday.n + cats.special.n, pre = cats.weekday.t + cats.holiday.t + cats.special.t;
    const cDed = st.deductions.reduce((s, d) => s + Math.max(0, +d.amount || 0), 0), base = Math.max(0, pre - cDed);
    let rDed = 0, pct = 0;
    if (st.rateMode === "auto") { rDed = calcAuto(base); pct = base > 0 ? (rDed / base) * 100 : 0; } else { pct = Math.max(0, +st.fixedRate || 0); rDed = Math.floor(base * (pct / 100)); }
    const tDed = cDed + rDed, post = Math.max(0, pre - tDed);
    return { dates, cats, tc, tw, to, tn, pre, cDed, base, rDed, pct, tDed, post };
}

function calcRecords(st){
    const targetYear = Number(st.year);
    let cumPre=0, cumPost=0, cumDays=0, cumWork=0;
    for(let m=1; m<=12; m++){
        const s=sumPeriod(targetYear, m, st);
        cumPre+=s.pre;
        cumPost+=s.post;
        cumDays+=s.tc;
        cumWork+=s.tw;
    }
    return{cumPre,cumPost,cumDays,cumWork};
}

function parseEntryItem(v){
    if (typeof v === "string") {
        const parts = v.split(",");
        const range = parts[0] || "";
        const dashIdx = range.indexOf("-");
        const startVal = dashIdx >= 0 ? range.slice(0, dashIdx) : range;
        const endVal = dashIdx >= 0 ? range.slice(dashIdx + 1) : "";
        const breakMin = parts[1] !== undefined && parts[1] !== "" ? Math.max(0, +parts[1] || 0) : 60;
        const overrideType = normalizeCatKey(parts[2]);
        return {
            start: startVal ? String(startVal) : "",
            end: endVal ? String(endVal) : "",
            breakMin,
            overrideType
        };
    }
    if (v && typeof v === "object") {
        const sVal = v.start !== undefined ? v.start : v.st;
        const eVal = v.end !== undefined ? v.end : v.en;
        const bVal = v.breakMin !== undefined ? v.breakMin : v.b;
        const oVal = v.overrideType !== undefined ? v.overrideType : v.ot;
        return {
            start: sVal ? String(sVal) : "",
            end: eVal ? String(eVal) : "",
            breakMin: bVal !== undefined && bVal !== null ? Math.max(0, +bVal || 0) : 60,
            overrideType: normalizeCatKey(oVal)
        };
    }
    return null;
}

function normalizeState(raw){
    const baseDef = JSON.parse(JSON.stringify(DEF));
    if(!raw || typeof raw !== "object") return baseDef;

    const rawYear = raw.year !== undefined ? raw.year : raw.y;
    const rawMonth = raw.month !== undefined ? raw.month : raw.m;
    const rawClosingDay = raw.closingDay !== undefined ? raw.closingDay : raw.cd;
    const rawStepMin = raw.stepMin !== undefined ? raw.stepMin : raw.sm;
    const rawPeriodRates = (raw.periodRates && typeof raw.periodRates === "object") ? raw.periodRates : ((raw.pr && typeof raw.pr === "object") ? raw.pr : {});
    const rawEntries = (raw.entries && typeof raw.entries === "object") ? raw.entries : ((raw.e && typeof raw.e === "object") ? raw.e : {});
    const rawPeriodManuals = (raw.periodManuals && typeof raw.periodManuals === "object") ? raw.periodManuals : ((raw.pm && typeof raw.pm === "object") ? raw.pm : {});
    const rawSpecialRanges = Array.isArray(raw.specialRanges) ? raw.specialRanges : (Array.isArray(raw.sr) ? raw.sr : []);
    const rawDeductions = Array.isArray(raw.deductions) ? raw.deductions : (Array.isArray(raw.dd) ? raw.dd : null);
    const rawRateMode = raw.rateMode !== undefined ? raw.rateMode : raw.rm;
    const rawFixedRate = raw.fixedRate !== undefined ? raw.fixedRate : raw.fr;

    const closingDay = normalizeClosingDay(rawClosingDay);
    const stepMin = normalizeStepMin(rawStepMin);

    const rawRates = (raw.rates && typeof raw.rates === "object") ? raw.rates : {};
    const normRates = {
        weekday: rawRates.weekday !== undefined ? Math.max(0, +rawRates.weekday || 0) : (rawRates.w !== undefined ? Math.max(0, +rawRates.w || 0) : baseDef.rates.weekday),
        holiday: rawRates.holiday !== undefined ? Math.max(0, +rawRates.holiday || 0) : (rawRates.h !== undefined ? Math.max(0, +rawRates.h || 0) : baseDef.rates.holiday),
        special: rawRates.special !== undefined ? Math.max(0, +rawRates.special || 0) : (rawRates.s !== undefined ? Math.max(0, +rawRates.s || 0) : baseDef.rates.special)
    };

    const normPeriodRates = {};
    Object.entries(rawPeriodRates).forEach(([pkRaw, pr]) => {
        if (!pr || typeof pr !== "object") return;
        const pk = unpackPeriodKey(pkRaw);
        const item = {};
        CAT_KEYS.forEach(k => {
            const sk = CAT_SHORT[k];
            const v = pr[k] !== undefined && pr[k] !== null ? pr[k] : pr[sk];
            if (v !== undefined && v !== null) item[k] = Math.max(0, +v || 0);
        });
        if (Object.keys(item).length > 0) normPeriodRates[pk] = item;
    });

    const normEntries = {};
    Object.entries(rawEntries).forEach(([kRaw, v]) => {
        const parsed = parseEntryItem(v);
        if (!parsed) return;
        normEntries[unpackDateKey(kRaw)] = parsed;
    });

    const normManuals = {};
    Object.entries(rawPeriodManuals).forEach(([pkRaw, pm]) => {
        const pk = unpackPeriodKey(pkRaw);
        if (Array.isArray(pm)) {
            const toCat = (arr) => ({
                w: Math.max(0, +(Array.isArray(arr) && arr[0]) || 0),
                o: Math.max(0, +(Array.isArray(arr) && arr[1]) || 0),
                n: Math.max(0, +(Array.isArray(arr) && arr[2]) || 0)
            });
            normManuals[pk] = {
                days: Math.max(0, parseInt(pm[0], 10) || 0),
                weekday: toCat(pm[1]),
                holiday: toCat(pm[2]),
                special: toCat(pm[3])
            };
            return;
        }
        if (!pm || typeof pm !== "object") return;
        const dVal = pm.days !== undefined ? pm.days : pm.d;
        const pickCat = (k) => {
            const sk = CAT_SHORT[k];
            const src = (pm[k] && typeof pm[k] === "object") ? pm[k] : ((pm[sk] && typeof pm[sk] === "object") ? pm[sk] : {});
            return {
                w: Math.max(0, +src.w || 0),
                o: Math.max(0, +src.o || 0),
                n: Math.max(0, +src.n || 0)
            };
        };
        normManuals[pk] = {
            days: Math.max(0, parseInt(dVal, 10) || 0),
            weekday: pickCat("weekday"),
            holiday: pickCat("holiday"),
            special: pickCat("special")
        };
    });

    const normRanges = rawSpecialRanges.map((r, idx) => {
        if (Array.isArray(r)) {
            return {
                id: `sp_${idx}_${r[0]}_${r[1]}`,
                startMonth: +r[0],
                startDay: +r[1],
                endMonth: +r[2],
                endDay: +r[3]
            };
        }
        const sm = r.startMonth !== undefined ? r.startMonth : r.sm;
        const sd = r.startDay !== undefined ? r.startDay : r.sd;
        const em = r.endMonth !== undefined ? r.endMonth : r.em;
        const ed = r.endDay !== undefined ? r.endDay : r.ed;
        return {
            id: r.id || `sp_${idx}_${sm}_${sd}`,
            startMonth: +sm,
            startDay: +sd,
            endMonth: +em,
            endDay: +ed
        };
    });

    const normDeductions = rawDeductions && rawDeductions.length
        ? rawDeductions.map((d, idx) => {
            if (Array.isArray(d)) {
                return {
                    id: `d_${idx}`,
                    name: d[0] || "差引項目",
                    amount: Math.max(0, +d[1] || 0)
                };
            }
            const nm = d.name !== undefined ? d.name : d.n;
            const am = d.amount !== undefined ? d.amount : d.a;
            return {
                id: d.id || `d_${idx}`,
                name: nm || "差引項目",
                amount: Math.max(0, +am || 0)
            };
        })
        : baseDef.deductions;

    return {
        ...baseDef,
        year: rawYear !== undefined ? +rawYear : baseDef.year,
        month: rawMonth !== undefined ? +rawMonth : baseDef.month,
        closingDay,
        stepMin,
        rates: normRates,
        periodRates: normPeriodRates,
        specialRanges: normRanges,
        entries: normEntries,
        periodManuals: normManuals,
        rateMode: rawRateMode === "fixed" ? "fixed" : "auto",
        fixedRate: rawFixedRate !== undefined ? Math.max(0, +rawFixedRate || 0) : baseDef.fixedRate,
        deductions: normDeductions
    };
}

let appState=(()=>{try{const r=localStorage.getItem(STORAGE_KEY);if(!r)return JSON.parse(JSON.stringify(DEF));return normalizeState(JSON.parse(r));}catch(e){return JSON.parse(JSON.stringify(DEF));}})();

const save=()=>{try{localStorage.setItem(STORAGE_KEY,serializeCompactJson(appState));}catch(e){}};
const note=(m,center=false)=>{toast={msg:m,center};render();clearTimeout(tTimer);tTimer=setTimeout(()=>{toast=null;render();},2200);};
const fixSel=()=>{const ds=pDates(appState.year,appState.month,appState.closingDay);if(!ds.some(d=>d.iso===selIso))selIso=ds.at(0).iso;};

let selIso = todayIso, actPanel = null, pPhase = "closed", pTimer = null, openDD = null, spF = { sm: "", sd: "", em: "", ed: "", id: null }, bkTxt = "", restoreJsonInput = "", toast = null, tTimer = null, confirmModal = null;
let openManual = false;

const initPeriod = getInitialPeriod(appState.closingDay);
appState.year = initPeriod.year;
appState.month = initPeriod.month;
fixSel();
if (pDates(appState.year, appState.month, appState.closingDay).some(d => d.iso === todayIso)) {
    selIso = todayIso;
}

async function copyJsonToClipboard(jsonStr){
    if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(jsonStr);
        return true;
    }
    const ta = document.createElement("textarea");
    ta.value = jsonStr;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
}

async function triggerSave(){
    save();
    const jsonStr = serializeCompactJson(appState);
    bkTxt = jsonStr;
    try {
        await copyJsonToClipboard(jsonStr);
        note("JSONデータがクリップボードに保存されました", true);
    } catch (e) {
        render();
        note("JSONデータがクリップボードに保存されました", true);
    }
}

function executeRestore(rawJson){
    const trimmed = (rawJson || "").trim();
    if (!trimmed) {
        note("JSONデータを貼り付けてください");
        return;
    }
    try {
        const parsed = JSON.parse(trimmed);
        appState = normalizeState(parsed);
        save();
        restoreJsonInput = "";
        bkTxt = serializeCompactJson(appState);
        fixSel();
        render();
        note("復元しました");
    } catch (e) {
        note("JSONデータが正しくありません");
    }
}

function executeReset(){
    appState = JSON.parse(JSON.stringify(DEF));
    const pInit = getInitialPeriod(appState.closingDay);
    appState.year = pInit.year;
    appState.month = pInit.month;
    bkTxt = "";
    restoreJsonInput = "";
    spF = { sm: "", sd: "", em: "", ed: "", id: null };
    try {
        localStorage.setItem(STORAGE_KEY, serializeCompactJson(appState));
    } catch (e) {}
    fixSel();
    if (pDates(appState.year, appState.month, appState.closingDay).some(d => d.iso === todayIso)) {
        selIso = todayIso;
    }
    render();
    note("初期化しました");
}

function openConfirm(options){
    confirmModal = {
        message: options.message,
        onConfirm: options.onConfirm,
        isDanger: Boolean(options.isDanger),
        withJsonInput: Boolean(options.withJsonInput),
        confirmLabel: options.confirmLabel || "実行する"
    };
    render();
}

function closeConfirm(){
    confirmModal = null;
    render();
}

const chgM=dm=>{let m=appState.month+dm,y=appState.year;if(m<1){m=12;y--;}else if(m>12){m=1;y++;}appState.year=y;appState.month=m;fixSel();openDD=null;save();render();};
const chgY=dy=>{appState.year+=dy;fixSel();openDD=null;save();render();};

let panelEls = null;

function ensurePanelEls() {
    const root = document.getElementById("app");
    if (!root) return null;
    if (!panelEls || !root.contains(panelEls.bd)) {
        const bd = el("div", "fixed inset-0 top-[49px] z-20 bg-slate-900/45 backdrop-anim opacity-0 pointer-events-none");
        bd.onclick = clsPanel;
        const pw = el("div", "fixed left-0 right-0 top-[49px] z-30 max-w-md mx-auto px-2.5 pt-1.5 pointer-events-none");
        const pc = el("div", "bg-white rounded-2xl shadow-xl border border-slate-200/90 p-3.5 panel-anim panel-entering");
        pw.append(pc);
        panelEls = { bd, pw, pc };
    }
    return panelEls;
}

function syncPanelDOM(sum, rec = calcRecords(appState)) {
    const els = ensurePanelEls();
    if (!els) return;
    const { bd, pw, pc } = els;
    if (!bd.parentElement) document.getElementById("app").append(bd, pw);

    const active = Boolean(actPanel && pPhase !== "closed");
    if (actPanel && pPhase !== "closed") {
        pc.innerHTML = "";
        pc.append(buildPanel(sum, rec));
    }

    if (!active) {
        bd.className = "fixed inset-0 top-[49px] z-20 bg-slate-900/45 backdrop-anim opacity-0 pointer-events-none";
        pc.className = "bg-white rounded-2xl shadow-xl border border-slate-200/90 p-3.5 panel-anim panel-entering";
        return;
    }

    const isOpen = pPhase === "open";
    bd.className = `fixed inset-0 top-[49px] z-20 bg-slate-900/45 backdrop-anim ${isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`;
    pc.className = `bg-white rounded-2xl shadow-xl border border-slate-200/90 p-3.5 panel-anim ${isOpen ? "panel-open" : pPhase === "entering" ? "panel-entering" : "panel-closing"}`;
}

function togPanel(t) {
    clearTimeout(pTimer);
    openDD = null;
    if (actPanel === t && (pPhase === "open" || pPhase === "entering")) {
        clsPanel();
        return;
    }
    actPanel = t;
    pPhase = "entering";
    render();
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (actPanel === t && pPhase === "entering") {
            pPhase = "open";
            syncPanelDOM(sumPeriod(appState.year, appState.month, appState));
            renderHeaderButtons();
        }
    }));
}

function clsPanel() {
    if (!actPanel || pPhase === "closing" || pPhase === "closed") return;
    pPhase = "closing";
    syncPanelDOM(sumPeriod(appState.year, appState.month, appState));
    renderHeaderButtons();
    pTimer = setTimeout(() => {
        actPanel = null;
        pPhase = "closed";
        syncPanelDOM(sumPeriod(appState.year, appState.month, appState));
    }, 900);
}

const updEnt=p=>{appState.entries[selIso]={...(appState.entries[selIso]||{start:"",end:"",breakMin:60,overrideType:null}),...p};save();render();};
document.addEventListener("pointerdown",e=>{if(openDD&&!e.target.closest("[data-dd]")){openDD=null;render();}});
const el=(tag,cls="",txt="",at={})=>{const d=document.createElement(tag);if(cls)d.className=cls;if(txt!=="")d.textContent=txt;Object.entries(at).forEach(([k,v])=>d.setAttribute(k,v));return d;};
function createClockIcon(cls = "w-4 h-4"){
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("class", cls);
    svg.setAttribute("aria-hidden", "true");

    const circle = document.createElementNS(svgNS, "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "12");
    circle.setAttribute("r", "9");

    const hands = document.createElementNS(svgNS, "path");
    hands.setAttribute("d", "M12 7v5l3 2");

    svg.append(circle, hands);
    return svg;
}
function buildTimeDD(t,cur){
    const step = normalizeStepMin(appState.stepMin);
    const p=cur.split(":"),ch=p.length===2?+p.at(0):9,cm=p.length===2?+p.at(1):0;
    const wrap=el("div","absolute top-full left-0 right-0 w-full mt-1 z-40 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden box-border");
    const hd=el("div","grid grid-cols-2 bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 text-center py-1");
    hd.append(el("div","","時"),el("div","","分"));
    const body=el("div","grid grid-cols-2 h-36"),colH=el("div","overflow-y-auto slim-scroll border-r border-slate-100"),colM=el("div","overflow-y-auto slim-scroll");
    for(let h=0;h<24;h++){
        const b=el("button",`w-full py-1 text-center text-[11px] font-bold tabular-nums ${h===ch?"bg-blue-600 text-white":"text-slate-700 hover:bg-slate-100"}`,String(h).padStart(2,"0"),{type:"button"});
        b.onclick=()=>{const curE=appState.entries[selIso]||{start:"",end:"",breakMin:60,overrideType:null};const cs=curE[t]||(t==="start"?"9:00":"18:00");const m=cs.includes(":")?+cs.split(":").at(1):0;updEnt({[t]:`${h}:${String(m).padStart(2,"0")}`});};
        colH.append(b);
    }
    const mStep = step === 1 ? 5 : step;
    for(let m=0;m<60;m+=mStep){
        const b=el("button",`w-full py-1 text-center text-[11px] font-bold tabular-nums ${m===cm?"bg-blue-600 text-white":"text-slate-700 hover:bg-slate-100"}`,String(m).padStart(2,"0"),{type:"button"});
        b.onclick=()=>{const curE=appState.entries[selIso]||{start:"",end:"",breakMin:60,overrideType:null};const cs=curE[t]||(t==="start"?"9:00":"18:00");const h=cs.includes(":")?+cs.split(":").at(0):9;updEnt({[t]:`${h}:${String(m).padStart(2,"0")}`});};
        colM.append(b);
    }
    body.append(colH,colM);wrap.append(hd,body);return wrap;
}

function buildCompactDD(items, curVal, onSelect){
    const wrap = el("div", "absolute top-full left-0 right-0 w-full mt-1 z-40 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden box-border");
    const list = el("div", "max-h-36 overflow-y-auto slim-scroll");
    items.forEach(({ val, label }) => {
        const active = val === curVal;
        const itemBtn = el("button", `w-full px-3 py-1.5 text-left text-xs font-bold tabular-nums flex items-center justify-between border-b last:border-b-0 border-slate-100 ${active ? "bg-blue-600 text-white" : "text-slate-700 hover:bg-slate-100"}`, "", { type: "button" });
        itemBtn.append(el("span", "", label));
        if (active) itemBtn.append(el("span", "text-[11px]", "✓"));
        itemBtn.onclick = () => {
            openDD = null;
            onSelect(val);
        };
        list.append(itemBtn);
    });
    wrap.append(list);
    return wrap;
}

function buildPanel(sum){
    const rec = calcRecords(appState);
    const effRates = getEffectiveRates(appState, appState.year, appState.month);
    const customRate = hasCustomPeriodRate(appState, appState.year, appState.month);
    const box=el("div","flex flex-col gap-2.5"),top=el("div","flex items-center justify-between");
    top.append(el("h2","text-sm font-bold text-slate-900",actPanel==="rates"?"¥":actPanel==="percent"?"調整率・差引項目":"内訳"),el("button","w-6 h-6 rounded-full bg-slate-100 text-slate-500 text-xs font-bold","×",{type:"button"}));
    top.lastChild.onclick=clsPanel;box.append(top);
    if(actPanel==="rates"){
        const mRateBox = el("div", "bg-slate-50/90 border border-slate-200/80 rounded-xl p-2.5 flex flex-col gap-2");
        const mRateHd = el("div", "flex items-center justify-between gap-2");
        const mRateTitleW = el("div", "flex items-center gap-1.5");
        mRateTitleW.append(
            el("span", "text-xs font-bold text-slate-800", `${appState.month}月期の時給`),
            el("span", `text-[10px] font-bold px-1.5 py-0.5 rounded ${customRate ? "bg-blue-100 text-blue-700" : "bg-slate-200/80 text-slate-600"}`, customRate ? "月別設定中" : "基本時給適用")
        );
        mRateHd.append(mRateTitleW);
        if (customRate) {
            const clrBtn = el("button", "text-[10px] font-bold text-rose-500 hover:underline", "基本時給に戻す", { type: "button" });
            clrBtn.onclick = () => {
                if (appState.periodRates) delete appState.periodRates[`${appState.year}-${appState.month}`];
                save();
                render();
            };
            mRateHd.append(clrBtn);
        }
        mRateBox.append(mRateHd);

        const g=el("div","grid grid-cols-3 gap-2");
        [["weekday","平日","border-l-slate-400","text-slate-600"],["holiday","土日祝","border-l-blue-500","text-blue-600"],["special","特異日","border-l-purple-500","text-purple-600"]].forEach(([k,l,b,c])=>{
            const card=el("div",`bg-white border border-slate-200 border-l-4 ${b} rounded-xl p-2`),inp=el("input","w-full text-right text-xs font-bold tabular-nums bg-transparent outline-none","",{type:"text",inputmode:"numeric",value:effRates[k]});
            inp.onfocus=e=>e.target.select();inp.onchange=e=>{setPeriodRateValue(appState, appState.year, appState.month, k, e.target.value);save();render();};
            card.append(el("div",`text-[10px] font-bold ${c} mb-1`,l),inp);g.append(card);
        });
        mRateBox.append(g);
        box.append(mRateBox);

        const baseRateBox = el("div", "bg-slate-50/70 border border-slate-200/70 rounded-xl p-2.5 flex flex-col gap-1.5");
        baseRateBox.append(el("div", "text-[11px] font-bold text-slate-600", "共通の基本時給（未設定月の基準）"));
        const bg3 = el("div", "grid grid-cols-3 gap-2");
        [["weekday","平日","text-slate-600"],["holiday","土日祝","text-blue-600"],["special","特異日","text-purple-600"]].forEach(([k,l,c])=>{
            const bCard = el("div", "bg-white border border-slate-200/90 rounded-lg px-2 py-1.5");
            const bInp = el("input", "w-full text-right text-xs font-bold tabular-nums text-slate-700 bg-transparent outline-none", "", { type: "text", inputmode: "numeric", value: appState.rates[k] });
            bInp.onfocus = e => e.target.select();
            bInp.onchange = e => {
                appState.rates[k] = Math.max(0, parseInt(e.target.value.replace(/\D/g, ""), 10) || 0);
                save();
                render();
            };
            bCard.append(el("div", `text-[10px] font-bold ${c} mb-0.5`, l), bInp);
            bg3.append(bCard);
        });
        baseRateBox.append(bg3);
        box.append(baseRateBox);

        const ruleB = el("div", "bg-slate-50/90 border border-slate-200/80 rounded-xl p-2.5 flex flex-col gap-2");
        ruleB.append(el("div", "text-xs font-bold text-slate-700", "締め日・時間刻み設定"));
        const ruleG = el("div", "grid grid-cols-2 gap-2");

        const curCd = normalizeClosingDay(appState.closingDay);
        const cdWrap = el("div", "relative w-full", "", { "data-dd": "1" });
        cdWrap.append(el("label", "block text-[10px] font-bold text-slate-500 mb-1", "締め日"));
        const cdBtn = el("button", "w-full h-9 bg-white border border-slate-200 rounded-xl px-3 flex items-center justify-between text-xs font-bold text-slate-800 tabular-nums", "", { type: "button" });
        cdBtn.append(el("span", "", `${curCd}日締め`), el("span", "text-slate-400 text-[10px]", openDD === "closingDay" ? "▲" : "▼"));
        cdBtn.onclick = () => { openDD = openDD === "closingDay" ? null : "closingDay"; render(); };
        cdWrap.append(cdBtn);
        if (openDD === "closingDay") {
            const cdItems = Array.from({ length: 31 }, (_, i) => ({ val: i + 1, label: `${i + 1}日締め` }));
            cdWrap.append(buildCompactDD(cdItems, curCd, v => {
                appState.closingDay = normalizeClosingDay(v);
                fixSel();
                save();
                render();
            }));
        }

        const curStep = normalizeStepMin(appState.stepMin);
        const stWrap = el("div", "relative w-full", "", { "data-dd": "1" });
        stWrap.append(el("label", "block text-[10px] font-bold text-slate-500 mb-1", "時間刻み"));
        const stBtn = el("button", "w-full h-9 bg-white border border-slate-200 rounded-xl px-3 flex items-center justify-between text-xs font-bold text-slate-800 tabular-nums", "", { type: "button" });
        stBtn.append(el("span", "", `${curStep}分刻み`), el("span", "text-slate-400 text-[10px]", openDD === "stepMin" ? "▲" : "▼"));
        stBtn.onclick = () => { openDD = openDD === "stepMin" ? null : "stepMin"; render(); };
        stWrap.append(stBtn);
        if (openDD === "stepMin") {
            const stItems = [1, 5, 10, 15, 30].map(m => ({ val: m, label: `${m}分刻み` }));
            stWrap.append(buildCompactDD(stItems, curStep, v => {
                appState.stepMin = normalizeStepMin(v);
                save();
                render();
            }));
        }

        ruleG.append(cdWrap, stWrap);
        ruleB.append(ruleG);
        box.append(ruleB);

        const spB=el("div","bg-slate-50/90 border border-slate-200/80 rounded-xl p-2.5 flex flex-col gap-1.5");
        spB.append(el("div","text-xs font-bold text-purple-600","特異日期間の設定"));
        const mkRow=(lbl,km,kd,maxD)=>{
            const r=el("div","bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 text-xs");
            const im=el("input","w-9 text-center font-bold tabular-nums bg-slate-100 rounded py-0.5 outline-none","",{type:"text",inputmode:"numeric",placeholder:"--",value:spF[km]});
            const id=el("input","w-9 text-center font-bold tabular-nums bg-slate-100 rounded py-0.5 outline-none","",{type:"text",inputmode:"numeric",placeholder:"--",value:spF[kd]});
            im.onfocus=id.onfocus=e=>e.target.select();
            im.oninput=e=>{let v=e.target.value.replace(/\D/g,"").slice(0,2);if(v!=="")v=String(Math.min(12,Math.max(1,+v)));spF[km]=e.target.value=v;updBtn();};
            id.oninput=e=>{let v=e.target.value.replace(/\D/g,"").slice(0,2);if(v!=="")v=String(Math.min(maxD,Math.max(1,+v)));spF[kd]=e.target.value=v;updBtn();};
            r.append(el("span","text-slate-500 font-bold",lbl),im,el("span","text-slate-500 font-bold","月"),id,el("span","text-slate-500 font-bold","日"));return r;
        };
        const addB=el("button","w-full py-1.5 rounded-lg text-xs font-bold","", {type:"button"});
        const updBtn=()=>{const ok=spF.sm&&spF.sd&&spF.em&&spF.ed;addB.disabled=!ok;addB.textContent=spF.id?"この期間を更新":"+ この期間を追加";addB.className=`w-full py-1.5 rounded-lg text-xs font-bold ${ok?"bg-purple-600 text-white":"bg-slate-200 text-slate-400"}`;};
        updBtn();addB.onclick=()=>{if(!(spF.sm&&spF.sd&&spF.em&&spF.ed))return;const obj={id:spF.id||"sp_"+Date.now(),startMonth:+spF.sm,startDay:+spF.sd,endMonth:+spF.em,endDay:+spF.ed};appState.specialRanges=spF.id?appState.specialRanges.map(r=>r.id===spF.id?obj:r):[...appState.specialRanges,obj];spF={sm:"",sd:"",em:"",ed:"",id:null};save();render();};
        spB.append(mkRow("開始:","sm","sd",31),mkRow("終了:","em","ed",31),addB);
        if(appState.specialRanges.length){
            const tgW=el("div","pt-1.5 border-t border-slate-200 flex flex-wrap gap-1.5");
            appState.specialRanges.forEach(r=>{
                const tg=el("div","inline-flex items-center gap-1 bg-purple-100 text-purple-900 border border-purple-200 rounded-lg px-2 py-0.5 text-[11px] font-bold tabular-nums");
                const eb=el("button","",`${r.startMonth}/${r.startDay} 〜 ${r.endMonth}/${r.endDay}`,{type:"button"});eb.onclick=()=>{spF={sm:String(r.startMonth),sd:String(r.startDay),em:String(r.endMonth),ed:String(r.endDay),id:r.id};render();};
                const db=el("button","text-purple-500 pl-0.5","×",{type:"button"});db.onclick=()=>{appState.specialRanges=appState.specialRanges.filter(x=>x.id!==r.id);if(spF.id===r.id)spF={sm:"",sd:"",em:"",ed:"",id:null};save();render();};
                tg.append(eb,db);tgW.append(tg);
            });spB.append(tgW);
        }
        const bk=el("div","bg-slate-50/90 border border-slate-200/80 rounded-xl p-2.5 flex flex-col gap-1.5"),br=el("div","flex gap-1.5");
        const bi=el("input","w-full text-[10px] bg-white border border-slate-200 rounded-lg px-2 py-1 outline-none","",{type:"text",placeholder:"JSONデータを貼り付けて復元",value:bkTxt});bi.oninput=e=>bkTxt=e.target.value;
        const bExp=el("button","flex-1 py-1.5 rounded-lg bg-slate-800 text-white text-[11px] font-bold","JSONをコピー",{type:"button"});bExp.onclick=async()=>{bkTxt=serializeCompactJson(appState);try{await copyJsonToClipboard(bkTxt);note("JSONをコピーしました");}catch(e){render();note("下の欄にJSONを出力しました");}};
        const bImp=el("button","flex-1 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-[11px] font-bold","貼り付けて復元",{type:"button"});bImp.onclick=()=>{executeRestore(bkTxt);};
        br.append(bExp,bImp);bk.append(el("div","text-[11px] font-bold text-slate-700","JSONバックアップ & 復元"),br,bi);box.append(spB,bk);
    }
    if(actPanel==="percent"){
        const tabs=el("div","grid grid-cols-2 bg-slate-100 p-1 rounded-xl text-xs font-bold");
        [["auto","対象額連動（自動）"],["fixed","固定率（%）"]].forEach(([m,l])=>{
            const b=el("button",`py-1.5 rounded-lg ${appState.rateMode===m?"bg-blue-600 text-white shadow-sm":"text-slate-600"}`,l,{type:"button"});
            b.onclick=()=>{appState.rateMode=m;save();render();};tabs.append(b);
        });
        const card=el("div","bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 flex flex-col gap-2"),g=el("div","grid grid-cols-2 gap-2");
        const c1=el("div");c1.append(el("div","text-[10px] font-bold text-slate-500","基準対象額"),el("div","text-sm font-bold text-slate-900 tabular-nums",sum.base.toLocaleString()));
        const c2=el("div");c2.append(el("div","text-[10px] font-bold text-slate-500",appState.rateMode==="auto"?"適用率（実質）":"固定率（%）"));
        if(appState.rateMode==="auto"){c2.append(el("div","text-sm font-bold text-blue-600 tabular-nums",sum.pct.toFixed(2)+"%"));}
        else{const fi=el("input","w-20 text-sm font-bold text-blue-600 tabular-nums bg-white border border-slate-200 rounded px-1.5 py-0.5 outline-none","",{type:"text",inputmode:"decimal",value:appState.fixedRate});fi.onfocus=e=>e.target.select();fi.onchange=e=>{appState.fixedRate=Math.max(0,parseFloat(e.target.value)||0);save();render();};c2.append(fi);}
        g.append(c1,c2);

        const r2 = el("section", "grid grid-cols-2 gap-2");
        [["年間累計調整前合計", rec.cumPre.toLocaleString()], ["年間累計調整後合計", rec.cumPost.toLocaleString()]].forEach(([l, v]) => {
            const c = el("div", "bg-slate-50/90 border border-slate-200/80 rounded-xl px-3 py-1.5 flex items-center justify-between text-[11px] font-bold tabular-nums");
            c.append(el("span", "text-slate-500", l), el("span", "text-slate-900", v));
            r2.append(c);
        });
        const r3 = el("section", "grid grid-cols-2 gap-2");
        [["年間累計出勤日数", `${rec.cumDays}日`], ["年間累計総出勤時間", fmtM(rec.cumWork)]].forEach(([l, v]) => {
            const c = el("div", "bg-slate-50/90 border border-slate-200/80 rounded-xl px-3 py-1.5 flex items-center justify-between text-[11px] font-bold tabular-nums");
            c.append(el("span", "text-slate-500", l), el("span", "text-slate-900", v));
            r3.append(c);
        });

        card.append(g, r2, r3);
        const dBox=el("div","bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 flex flex-col gap-1.5");dBox.append(el("div","text-[11px] font-bold text-slate-600","差引項目設定"));
        appState.deductions.forEach(d=>{
            const row=el("div","flex items-center gap-1.5");
            const ni=el("input","flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold outline-none","",{type:"text",value:d.name});ni.onchange=e=>{d.name=e.target.value||"差引項目";save();render();};
            const ai=el("input","w-20 bg-white border border-slate-200 rounded-lg px-2 py-1 text-right text-xs font-bold tabular-nums outline-none","",{type:"text",inputmode:"numeric",value:d.amount});ai.onfocus=e=>e.target.select();ai.onchange=e=>{d.amount=Math.max(0,parseInt(e.target.value.replace(/\D/g,""),10)||0);save();render();};
            const db=el("button","text-rose-500 px-1 text-xs font-bold","🗑",{type:"button"});db.onclick=()=>{appState.deductions=appState.deductions.filter(x=>x.id!==d.id);save();render();};
            row.append(ni,ai,db);dBox.append(row);
        });
        const addD=el("button","self-start text-[11px] font-bold text-blue-600 bg-blue-50 px-2.5 py-1 rounded-lg","+ 差引項目を追加",{type:"button"});addD.onclick=()=>{appState.deductions.push({id:"d_"+Date.now(),name:"差引項目",amount:0});save();render();};
        dBox.append(addD);box.append(tabs,card,dBox);
    }
    if(actPanel==="breakdown"){
        const tw=el("div","border border-slate-200/80 rounded-xl overflow-hidden"),tb=el("table","w-full table-fixed border-collapse text-slate-900 tabular-nums");
        const th=el("thead"),thr=el("tr","bg-slate-100 border-b border-slate-200 text-slate-600 font-bold");thr.style.fontSize="9.5px";
        [["区分","w-[14%] text-left px-1"],["内訳","w-[9%] text-center px-0.5"],["活動時間","w-[17%] text-right px-0.5"],["活動外時間","w-[18%] text-right px-0.5"],["夜間活動時間","w-[21%] text-right px-0.5"],["調整前合計","w-[21%] text-right px-1"]].forEach(([t,c])=>thr.append(el("th",`py-1.5 whitespace-nowrap ${c}`,t)));
        th.append(thr);const body=el("tbody");body.style.fontSize="10.5px";
        [sum.cats.weekday,sum.cats.holiday,sum.cats.special].forEach(r=>{
            const tr=el("tr","border-b border-slate-100");
            [[r.l,"text-left px-1 font-bold"],[r.c,"text-center px-0.5"],[fmtM(r.w),"text-right px-0.5"],[fmtM(r.o),"text-right px-0.5"],[fmtM(r.n),"text-right px-0.5"],[r.t.toLocaleString(),"text-right px-1 font-bold"]].forEach(([v,c])=>tr.append(el("td",`py-1.5 whitespace-nowrap ${c}`,String(v))));
            body.append(tr);
        });

        const ftr=el("tr","bg-slate-50 font-bold");
        [["全体合計","text-left px-1"],[sum.tc,"text-center px-0.5"],[fmtM(sum.tw),"text-right px-0.5"],[fmtM(sum.to),"text-right px-0.5"],[fmtM(sum.tn),"text-right px-0.5"],[sum.pre.toLocaleString(),"text-right px-1"]].forEach(([v,c])=>ftr.append(el("td",`py-1.5 whitespace-nowrap ${c}`,String(v))));
        body.append(ftr);tb.append(th,body);tw.append(tb);
        const sBox=el("div","bg-slate-50/90 border border-slate-200/80 rounded-xl p-2.5 flex flex-col gap-1 text-xs tabular-nums");
        const addL=(l,v,cls="text-slate-700",topB=false)=>{const r=el("div",`flex items-center justify-between ${cls} ${topB?"pt-1 mt-0.5 border-t border-slate-200/80":""}`);r.append(el("span","",l),el("span","font-bold",v));sBox.append(r);};
        addL("活動外時間計:",fmtM(sum.to),"text-slate-600");addL("夜間活動時間計:",fmtM(sum.tn),"text-slate-600");addL("調整前合計:",sum.pre.toLocaleString(),"text-slate-700",true);
        appState.deductions.filter(d=>+d.amount>0).forEach(d=>addL(`${d.name}:`, "-"+(+d.amount).toLocaleString(),"text-rose-600 font-medium"));
        addL("基準対象額:",sum.base.toLocaleString(),"text-slate-700");
        addL(`適用率 (${appState.rateMode==="auto"?`自動連動: ${sum.pct.toFixed(2)}%`:`固定: ${sum.pct.toFixed(1)}%`}):`,"-"+sum.rDed.toLocaleString(),"text-rose-600 font-medium");
        addL("調整後合計:",sum.post.toLocaleString(),"text-sm font-bold text-blue-600",true);
        box.append(tw,sBox);
    }
    return box;
}

function renderHeaderButtons() {
    document.querySelectorAll("[data-panel-btn]").forEach(b => {
        const k = b.getAttribute("data-panel-btn");
        const on = actPanel === k && pPhase !== "closing" && pPhase !== "closed";
        b.className = b.className
            .replace(/\bbg-blue-600 text-white border-blue-600\b|\bbg-slate-100 text-slate-700 border-slate-200\/80\b/g, "")
            .trim() + (on ? " bg-blue-600 text-white border-blue-600" : " bg-slate-100 text-slate-700 border-slate-200/80");
    });
}

function render() {
    const root = document.getElementById("app");
    root.innerHTML = "";
    panelEls = null;
    const sum = sumPeriod(appState.year, appState.month, appState), rec = calcRecords(appState);
    const effRates = getEffectiveRates(appState, appState.year, appState.month);
    const sp = selIso.split("-").map(Number), sY = sp.at(0), sM = sp.at(1), sD = sp.at(2);
    const sEnt = appState.entries[selIso] || { start: "", end: "", breakMin: 60, overrideType: null };
    const sInf = dayInfo(sY, sM, sD, sEnt, appState.specialRanges), sMet = calcDay(sEnt, +effRates[sInf.app] || 0, appState.stepMin);
    const hd = el("header", "sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/80 px-3 py-2.5 flex items-center justify-between");
    const yB = el("div", "flex items-center gap-1 bg-slate-100 rounded-full px-1.5 py-0.5 border border-slate-200/70");
    const py = el("button", "w-6 h-6 text-slate-600 text-xs font-bold", "<", { type: "button" }); py.onclick = () => chgY(-1);
    const ny = el("button", "w-6 h-6 text-slate-600 text-xs font-bold", ">", { type: "button" }); ny.onclick = () => chgY(1);
    yB.append(py, el("span", "text-xs font-bold tabular-nums px-1 text-slate-800", String(appState.year)), ny);
    const mB = el("div", "flex items-center gap-2");
    const pm = el("button", "w-7 h-7 rounded-full text-slate-600 hover:bg-slate-100 text-sm font-bold", "←", { type: "button" }); pm.onclick = () => chgM(-1);
    const nm = el("button", "w-7 h-7 rounded-full text-slate-600 hover:bg-slate-100 text-sm font-bold", "→", { type: "button" }); nm.onclick = () => chgM(1);
    mB.append(pm, el("span", "text-sm font-bold tabular-nums text-slate-900 min-w-[4.5rem] text-center", `${appState.month}月期`), nm);
    const rB = el("div", "flex items-center gap-1.5");
    [["rates", "¥", "w-8"], ["percent", "%", "w-8"], ["breakdown", "内訳", "px-2.5"]].forEach(([k, l, w]) => {
        const on = actPanel === k && pPhase !== "closing" && pPhase !== "closed";
        const b = el("button", `h-8 ${w} rounded-full text-xs font-bold border transition-colors ${on ? "bg-blue-600 text-white border-blue-600" : "bg-slate-100 text-slate-700 border-slate-200/80"}`, l, { type: "button", "data-panel-btn": k });
        b.onclick = () => togPanel(k); rB.append(b);
    });
    hd.append(yB, mB, rB); root.append(hd);

    if (toast) {
        const toastCls = toast.center
            ? "fixed inset-0 z-50 flex items-center justify-center pointer-events-none px-4"
            : "fixed top-14 left-1/2 -translate-x-1/2 z-50";
        const tw = el("div", toastCls);
        const badgeCls = toast.center
            ? "bg-slate-900/95 text-white text-sm font-bold px-5 py-3 rounded-2xl shadow-xl text-center"
            : "bg-slate-900/90 text-white text-xs font-medium px-3.5 py-1.5 rounded-full shadow-md";
        tw.append(el("div", badgeCls, toast.msg));
        root.append(tw);
    }
    syncPanelDOM(sum);

    const mn = el("main", "flex-1 px-2.5 pt-2.5 flex flex-col gap-2.5 swipe-area");
    let tStart = null;
    mn.addEventListener("touchstart", e => {
        if (e.touches.length === 1) tStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }, { passive: true });
    mn.addEventListener("touchend", e => {
        if (!tStart || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - tStart.x;
        const dy = e.changedTouches[0].clientY - tStart.y;
        tStart = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            chgM(dx < 0 ? 1 : -1);
        }
    }, { passive: true });
    const cal = el("section", "bg-slate-50/90 border border-slate-200/80 rounded-2xl p-2");

    const wh = el("div", "grid grid-cols-7 gap-1.5 mb-1.5 text-center text-[11px] font-bold");
    "日,月,火,水,木,金,土".split(",").forEach((w, i) => wh.append(el("div", i === 0 ? "text-rose-500" : i === 6 ? "text-sky-600" : "text-slate-600", w)));
    const gr = el("div", "grid grid-cols-7 gap-1.5"), f0 = sum.dates.at(0), blanks = new Date(f0.y, f0.m - 1, f0.d).getDay();
    for (let i = 0; i < blanks; i++) gr.append(el("div", "h-[54px]"));
    sum.dates.forEach((dO, idx) => {
        const ent = appState.entries[dO.iso], inf = dayInfo(dO.y, dO.m, dO.d, ent, appState.specialRanges), dm = calcDay(ent, +effRates[inf.app] || 0, appState.stepMin), sel = dO.iso === selIso;
        const bg = sel ? "bg-sky-200/75 border-blue-400 ring-1 ring-blue-300/60" : inf.spBadge ? "bg-purple-50/85 border-purple-200/80" : (inf.dow === 0 || inf.hol) ? "bg-rose-50/85 border-rose-200/80" : inf.dow === 6 ? "bg-sky-50/85 border-sky-200/80" : "bg-white border-slate-200/90";
        const dc = sel ? "text-blue-950 font-bold" : (inf.dow === 0 || inf.hol) ? "text-rose-600" : inf.dow === 6 ? "text-sky-600" : "text-slate-700";
        const cell = el("button", `h-[54px] rounded-xl border p-1 flex flex-col justify-between text-left transition-colors ${bg}`, "", { type: "button" });
        cell.onclick = () => { selIso = dO.iso; openDD = null; if (!appState.entries[dO.iso]) { appState.entries[dO.iso] = { start: "", end: "", breakMin: 60, overrideType: null }; save(); } render(); };
        const topR = el("div", "w-full flex items-center justify-between leading-none");
        topR.append(el("span", `text-[10px] font-bold tabular-nums ${dc}`, (idx === 0 || dO.d === 1) ? `${dO.m}/${dO.d}` : String(dO.d)));
        if (inf.spBadge) topR.append(el("span", "text-[8px] font-bold leading-none px-1 py-0.5 rounded bg-purple-600 text-white", "特"));
        else if (inf.holBadge) topR.append(el("span", "text-[8px] font-bold leading-none px-1 py-0.5 rounded bg-rose-500 text-white", "祝"));
        const botR = el("div", "w-full text-center leading-tight");
        if (dm.valid) botR.append(el("div", `text-[8.5px] tabular-nums tracking-tighter truncate ${sel ? "text-blue-900 font-medium" : "text-slate-500"}`, `${ent.start}-${ent.end}`), el("div", `text-[10px] font-bold tabular-nums leading-tight ${sel ? "text-blue-800" : "text-slate-900"}`, dm.amount.toLocaleString()));
        else botR.append(el("div", "h-[20px]"));
        cell.append(topR, botR); gr.append(cell);
    });
    cal.append(wh, gr); mn.append(cal);

    const form = el("section", "bg-slate-50/90 border border-slate-200/80 rounded-2xl p-3 flex flex-col gap-2.5");
    const fTop = el("div", "flex items-center justify-between"), fL = el("div", "flex items-center gap-2");
    const cLbl = sInf.app === "weekday" ? "平日" : sInf.app === "holiday" ? "土日祝" : "特異日";
    fL.append(el("span", "text-sm font-bold text-slate-900 tabular-nums", `${sM}月${sD}日 (${"日月火水木金土".at(sInf.dow)})`), el("span", "text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700", cLbl));
    fTop.append(fL);
    if (sEnt.start || sEnt.end || sEnt.overrideType) { const cb = el("button", "text-xs font-bold text-rose-500", "× 消去", { type: "button" }); cb.onclick = () => { delete appState.entries[selIso]; openDD = null; save(); render(); }; fTop.append(cb); }
    form.append(fTop);
    const g3 = el("div", "grid grid-cols-3 gap-2");
    [["start", "開始", "9:00"], ["end", "終了", "18:00"]].forEach(([k, l, defT]) => {
        const isOpen = openDD === k;
        const w = el("div", "relative w-full", "", { "data-dd": "1" });
        w.append(el("label", "block text-[10px] font-bold text-slate-500 mb-1", l));
        const bx = el("div", `w-full h-9 border rounded-xl flex items-stretch justify-between overflow-hidden transition-colors ${isOpen ? "border-blue-400 ring-1 ring-blue-300/50" : "border-slate-200"}`);
        const manZone = el("div", "flex-1 min-w-0 bg-white px-2 flex items-center");
        const inp = el("input", "w-full min-w-0 text-xs font-bold tabular-nums text-slate-900 bg-transparent outline-none", "", { type: "text", inputmode: "numeric", placeholder: "--:--", value: sEnt[k] || "" });
        inp.onfocus = e => e.target.select(); inp.onkeydown = e => { if (e.key === "Enter") e.target.blur(); };
        inp.onblur = e => { const v = e.target.value.trim(); if (!v) { updEnt({ [k]: "" }); return; } const n = normTime(v); n ? updEnt({ [k]: n }) : render(); };
        manZone.append(inp);
        const ic = el("button", `w-9 shrink-0 border-l border-slate-200 flex items-center justify-center transition-colors ${isOpen ? "bg-blue-100/80 text-blue-700" : "bg-slate-100/90 text-slate-600 hover:bg-slate-200/70 active:bg-slate-200"}`, "", { type: "button", title: "時刻ピッカーを開く", "aria-label": "時刻ピッカーを開く" });
        ic.append(createClockIcon("w-4 h-4"));
        ic.onclick = () => { openDD = openDD === k ? null : k; render(); };
        bx.append(manZone, ic); w.append(bx); if (isOpen) w.append(buildTimeDD(k, sEnt[k] || defT)); g3.append(w);
    });
    const bw = el("div", "w-full"); bw.append(el("label", "block text-[10px] font-bold text-slate-500 mb-1", "休み"));
    const bbx = el("div", "w-full h-9 bg-white border border-slate-200 rounded-xl px-2.5 flex items-center");
    const binp = el("input", "w-full text-right text-xs font-bold tabular-nums text-slate-900 bg-transparent outline-none", "", { type: "text", inputmode: "numeric", value: sEnt.breakMin !== undefined ? sEnt.breakMin : 60 });
    binp.onfocus = e => e.target.select(); binp.onchange = e => updEnt({ breakMin: Math.max(0, parseInt(e.target.value.replace(/\D/g, ""), 10) || 0) });
    bbx.append(binp); bw.append(bbx); g3.append(bw); form.append(g3);
    const cw = el("div", "relative w-full", "", { "data-dd": "1" }); cw.append(el("label", "block text-[10px] font-bold text-slate-500 mb-1", "適用区分"));
    const bCol = sInf.app === "weekday" ? "border-l-slate-400" : sInf.app === "holiday" ? "border-l-blue-500" : "border-l-purple-500";
    const cBtn = el("button", `w-full h-9 bg-white border border-slate-200 border-l-4 ${bCol} rounded-xl px-3 flex items-center justify-between text-xs font-bold text-slate-800 tabular-nums`, "", { type: "button" });
    cBtn.append(el("span", "", `${cLbl} (${effRates[sInf.app]})`), el("span", "text-slate-400 text-[10px]", openDD === "cat" ? "▲" : "▼"));
    cBtn.onclick = () => { openDD = openDD === "cat" ? null : "cat"; render(); }; cw.append(cBtn);
    if (openDD === "cat") {
        const menu = el("div", "absolute top-full left-0 right-0 mt-1 z-40 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden");
        [["weekday", "平日", "border-l-slate-400"], ["holiday", "土日祝", "border-l-blue-500"], ["special", "特異日", "border-l-purple-500"]].forEach(([k, l, bc]) => {
            const it = el("button", `w-full px-3 py-2 text-left text-xs font-bold text-slate-800 bg-white hover:bg-slate-50 border-l-4 ${bc} border-b last:border-b-0 border-slate-100 flex items-center justify-between tabular-nums`, "", { type: "button" });
            it.append(el("span", "", `${l} (${effRates[k]})`)); if (sInf.app === k) it.append(el("span", "text-blue-600 text-[11px]", "✓"));
            it.onclick = () => { openDD = null; updEnt({ overrideType: k }); }; menu.append(it);
        }); cw.append(menu);
    }
    form.append(cw);
    if (sMet.valid) { const bar = el("div", "bg-white border border-slate-200/80 rounded-xl px-3 py-1.5 flex items-center justify-between text-xs font-bold tabular-nums"); bar.append(el("span", "text-slate-600", `活動時間: ${fmtM(sMet.workMin)}`), el("span", "text-emerald-600", sMet.amount.toLocaleString())); form.append(bar); }
    mn.append(form);

    const pk = `${appState.year}-${appState.month}`;
    if (!appState.periodManuals) appState.periodManuals = {};
    const curPm = appState.periodManuals[pk] || { days: 0, weekday: { w: 0, o: 0, n: 0 }, holiday: { w: 0, o: 0, n: 0 }, special: { w: 0, o: 0, n: 0 } };
    const hasPm = (curPm.days || 0) > 0 || ["weekday", "holiday", "special"].some(k => curPm[k] && ((curPm[k].w || 0) > 0 || (curPm[k].o || 0) > 0 || (curPm[k].n || 0) > 0));

    const mBox = el("section", "bg-slate-50/90 border border-slate-200/80 rounded-2xl p-3 flex flex-col gap-2");
    const mHd = el("div", "flex items-center justify-between");
    const mTog = el("button", "flex items-center gap-1.5 text-left text-xs font-bold text-slate-800", "", { type: "button" });
    mTog.append(
        el("span", "", `${appState.month}月期 書類一括入力（時間手入力）`),
        hasPm ? el("span", "text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-700", "入力あり") : el("span", ""),
        el("span", "text-slate-400 text-[10px]", openManual ? "▲" : "▼")
    );
    mTog.onclick = () => { openManual = !openManual; render(); };
    mHd.append(mTog);
    if (hasPm) {
        const mClr = el("button", "text-xs font-bold text-rose-500", "× 消去", { type: "button" });
        mClr.onclick = () => { delete appState.periodManuals[pk]; save(); render(); };
        mHd.append(mClr);
    }
    mBox.append(mHd);

    if (openManual) {
        const updPm = (fn) => {
            const base = JSON.parse(JSON.stringify(appState.periodManuals[pk] || { days: 0, weekday: { w: 0, o: 0, n: 0 }, holiday: { w: 0, o: 0, n: 0 }, special: { w: 0, o: 0, n: 0 } }));
            fn(base);
            appState.periodManuals[pk] = base;
            save();
            render();
        };
        const dRow = el("div", "bg-white border border-slate-200 rounded-xl px-3 py-1.5 flex items-center justify-between text-xs");
        dRow.append(el("span", "font-bold text-slate-700", "出勤日数（日）"));
        const dInp = el("input", "w-16 text-right font-bold tabular-nums bg-slate-100 rounded px-2 py-1 outline-none", "", { type: "text", inputmode: "numeric", value: curPm.days || "", placeholder: "0" });
        dInp.onfocus = e => e.target.select();
        dInp.onchange = e => updPm(o => { o.days = Math.max(0, parseInt(e.target.value.replace(/\D/g, ""), 10) || 0); });
        dRow.append(dInp);
        mBox.append(dRow);

        const tbl = el("div", "bg-white border border-slate-200 rounded-xl p-2 flex flex-col gap-1.5");
        const th = el("div", "grid grid-cols-4 gap-1.5 text-[10px] font-bold text-slate-500 text-center");
        th.append(el("div", "text-left pl-1", "区分"), el("div", "", "通常勤務"), el("div", "", "時間外"), el("div", "", "夜間"));
        tbl.append(th);

        [["weekday", "平日", "text-slate-700"], ["holiday", "土日祝", "text-blue-600"], ["special", "特異日", "text-purple-600"]].forEach(([k, lbl, col]) => {
            const r = el("div", "grid grid-cols-4 gap-1.5 items-center");
            r.append(el("div", `text-[11px] font-bold pl-1 ${col}`, lbl));
            ["w", "o", "n"].forEach(f => {
                const valMin = (curPm[k] && curPm[k][f]) || 0;
                const inp = el("input", "w-full h-8 text-center text-xs font-bold tabular-nums bg-slate-50 border border-slate-200 rounded-lg outline-none focus:border-blue-400", "", {
                    type: "text",
                    inputmode: "numeric",
                    placeholder: "0:00",
                    value: valMin > 0 ? fmtM(valMin) : ""
                });
                inp.onfocus = e => e.target.select();
                inp.onkeydown = e => { if (e.key === "Enter") e.target.blur(); };
                inp.onblur = e => {
                    const mins = parseDurMin(e.target.value);
                    updPm(o => { if (!o[k]) o[k] = { w: 0, o: 0, n: 0 }; o[k][f] = mins; });
                };
                r.append(inp);
            });
            tbl.append(r);
        });
        tbl.append(el("div", "text-[10px] text-slate-400 text-right", "※「900」→9:00、「4550」→45:50 で自動変換"));
        mBox.append(tbl);
    }
    mn.append(mBox);

    const s3 = el("section", "grid grid-cols-3 gap-2");
    [["調整前合計", sum.pre.toLocaleString(), "bg-slate-100/90 border-slate-200/80", "text-slate-500", "text-slate-900"], ["調整率・差引項目", "-" + sum.tDed.toLocaleString(), "bg-slate-100/90 border-slate-200/80", "text-rose-500", "text-rose-600"], ["調整後合計", sum.post.toLocaleString(), "bg-sky-50/90 border-sky-200/80", "text-blue-600", "text-blue-600"]].forEach(([t, v, bg, lc, vc]) => {
        const c = el("div", `${bg} border rounded-2xl py-2.5 px-2 text-center cursor-default`); c.append(el("div", `text-[10px] font-bold ${lc} mb-0.5`, t), el("div", `text-sm font-bold ${vc} tabular-nums`, v)); s3.append(c);
    });
    const ft = el("footer", "pt-1 px-1 flex items-center justify-between text-xs font-bold text-slate-600 tabular-nums"); ft.append(el("span", "", `月間出勤日数: ${sum.tc}日`), el("span", "", `月間出勤総時間: ${fmtM(sum.tw)}`));
    const r2 = el("section", "grid grid-cols-2 gap-2");
    [["年間累計調整前合計", rec.cumPre.toLocaleString()], ["年間累計調整後合計", rec.cumPost.toLocaleString()]].forEach(([l, v]) => {
        const c = el("div", "bg-slate-50/90 border border-slate-200/80 rounded-xl px-3 py-1.5 flex items-center justify-between text-[11px] font-bold tabular-nums");
        c.append(el("span", "text-slate-500", l), el("span", "text-slate-900", v));
        r2.append(c);
    });
    const r3 = el("section", "grid grid-cols-2 gap-2");
    [["年間累計出勤日数", `${rec.cumDays}日`], ["年間累計総出勤時間", fmtM(rec.cumWork)]].forEach(([l, v]) => {
        const c = el("div", "bg-slate-50/90 border border-slate-200/80 rounded-xl px-3 py-1.5 flex items-center justify-between text-[11px] font-bold tabular-nums");
        c.append(el("span", "text-slate-500", l), el("span", "text-slate-900", v));
        r3.append(c);
    });

    const actRow = el("section", "grid grid-cols-3 gap-2 pt-0.5");
    const saveBtn = el("button", "py-2 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-xs font-bold shadow-sm transition-colors", "保存", { type: "button" });
    saveBtn.onclick = triggerSave;

    const restoreBtn = el("button", "py-2 rounded-xl bg-slate-100 hover:bg-slate-200 active:bg-slate-300 border border-slate-200 text-slate-800 text-xs font-bold transition-colors", "復元", { type: "button" });
    restoreBtn.onclick = () => {
        restoreJsonInput = "";
        openConfirm({
            message: "復元しますか？",
            onConfirm: (jsonVal) => executeRestore(jsonVal),
            isDanger: false,
            withJsonInput: true,
            confirmLabel: "復元する"
        });
    };

    const resetBtn = el("button", "py-2 rounded-xl bg-red-600 hover:bg-red-700 active:bg-red-800 text-white text-xs font-bold shadow-sm transition-colors", "初期化", { type: "button" });
    resetBtn.onclick = () => openConfirm({
        message: "本当に初期化しますか？",
        onConfirm: executeReset,
        isDanger: true,
        withJsonInput: false,
        confirmLabel: "初期化する"
    });

    actRow.append(saveBtn, restoreBtn, resetBtn);

    mn.append(s3, ft, r2, r3, actRow);
    root.append(mn);

    if (confirmModal) {
        const ov = el("div", "fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4");
        const dlg = el("div", "w-full max-w-xs bg-white rounded-2xl shadow-xl border border-slate-200 p-4 flex flex-col gap-3");
        dlg.append(el("div", "text-sm font-bold text-slate-900 text-center", confirmModal.message));

        let jsonArea = null;
        if (confirmModal.withJsonInput) {
            const lbl = el("label", "block text-[11px] font-bold text-slate-600", "保存したJSONデータを貼り付け");
            jsonArea = el("textarea", "w-full h-28 text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-xl p-2 outline-none focus:border-blue-400 resize-none", "", {
                placeholder: "ここにJSONデータをコピペしてください"
            });
            jsonArea.value = restoreJsonInput;
            jsonArea.oninput = e => { restoreJsonInput = e.target.value; };
            dlg.append(lbl, jsonArea);
        }

        const btnG = el("div", "grid grid-cols-2 gap-2");
        const cancelB = el("button", "py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold", "キャンセル", { type: "button" });
        cancelB.onclick = closeConfirm;
        const okCls = confirmModal.isDanger
            ? "py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
            : "py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold";
        const okB = el("button", okCls, confirmModal.confirmLabel, { type: "button" });
        okB.onclick = () => {
            const fn = confirmModal.onConfirm;
            const jsonVal = jsonArea ? jsonArea.value : restoreJsonInput;
            closeConfirm();
            if (typeof fn === "function") fn(jsonVal);
        };
        btnG.append(cancelB, okB);
        dlg.append(btnG);
        ov.append(dlg);
        root.append(ov);
    }
}

render();