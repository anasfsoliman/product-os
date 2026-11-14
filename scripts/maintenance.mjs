// Run only against the intended environment. Keeps review history for deduplication.
import pg from 'pg';
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL required');
const client=new pg.Client({connectionString:process.env.DATABASE_URL});await client.connect();
try{await client.query('BEGIN');await client.query('DELETE FROM sessions WHERE expires_at<now()');await client.query('DELETE FROM oauth_flows WHERE expires_at<now()');await client.query("DELETE FROM rate_limits WHERE bucket < floor(extract(epoch from now())/60)-1440");await client.query("UPDATE write_proposals SET status='cancelled' WHERE status='pending' AND expires_at<now()");await client.query('COMMIT');console.log('Expired authentication and rate-limit records cleaned; task review history retained.');}catch(e){await client.query('ROLLBACK');throw e;}finally{await client.end();}
