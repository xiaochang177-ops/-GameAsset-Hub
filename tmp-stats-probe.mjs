import Database from 'better-sqlite3';
const db = new Database('data/e2e/hub.db');
const one = sql => Number(db.prepare(sql).get().n ?? 0);
try { console.log('assetCount', one('SELECT count(*) n FROM assets')); } catch(e){ console.log('E1', e.message); }
try { console.log('approved', one(`SELECT count(DISTINCT a.id) n FROM assets a JOIN asset_sources s ON s.asset_id=a.id JOIN licenses l ON l.id=s.license_id WHERE l.human_reviewed=1`)); } catch(e){ console.log('E2', e.message); }
try { const day=new Date().toISOString().slice(0,10); console.log('trend', JSON.stringify(db.prepare('SELECT type, count(*) n FROM assets WHERE date(created_at)=? GROUP BY type').all(day))); } catch(e){ console.log('E3', e.message); }
try { console.log('dist', JSON.stringify(db.prepare(`SELECT coalesce(nullif(l.spdx,''),'Î´ÉùÃ÷') spdx, count(DISTINCT s.asset_id) n FROM asset_sources s LEFT JOIN licenses l ON l.id=s.license_id GROUP BY spdx ORDER BY n DESC`).all())); } catch(e){ console.log('E4', e.message); }
try { console.log('evmax', JSON.stringify(db.prepare('SELECT max(id) m FROM events').get())); } catch(e){ console.log('E5', e.message); }
try { console.log('dedup', JSON.stringify(db.prepare('SELECT g.merge_history h, a.bytes b FROM dedup_groups g JOIN assets a ON a.id=g.canonical_asset_id').all())); } catch(e){ console.log('E6', e.message); }
