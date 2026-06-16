-- Trump Pump signal seed data
-- Generated from Neon DB on 2026-06-15
-- Usage: psql $DATABASE_URL < seed.sql

-- Create table if not exists (matches Drizzle schema)
CREATE TABLE IF NOT EXISTS signals (
  id SERIAL PRIMARY KEY,
  ticker VARCHAR(10) NOT NULL,
  trigger VARCHAR(50) NOT NULL,
  trigger_date TIMESTAMPTZ NOT NULL,
  title VARCHAR(500) NOT NULL,
  details TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 0,
  trigger_event_date TIMESTAMPTZ NOT NULL,
  source_event_keys TEXT,
  source_events JSONB,
  company_name VARCHAR(200),
  has_stock BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Create indexes if not exists
CREATE INDEX IF NOT EXISTS idx_signals_ticker ON signals (ticker);
CREATE INDEX IF NOT EXISTS idx_signals_trigger_date ON signals (trigger_date);
CREATE INDEX IF NOT EXISTS idx_signals_level ON signals (level);
CREATE INDEX IF NOT EXISTS idx_signals_fts ON signals USING gin (to_tsvector('english', title || ' ' || details));

-- Clear existing data
TRUNCATE signals RESTART IDENTITY;

INSERT INTO signals (ticker, trigger, trigger_date, title, details, level, trigger_event_date, source_event_keys, source_events, company_name, has_stock, created_at) VALUES

('SPY', 'macro_bullish', '2026-06-13T00:00:00.000Z',
 'SPY — Macro Bullish [L1]',
 E'Trump announcing a major Iran nuclear deal with immediate opening of the Strait of Hormuz represents significant geopolitical de-escalation and resolution of a major global risk factor. This reduces oil price uncertainty, eases shipping/trade tensions, and is broadly bullish for US equities and the global economy.\n\n"Trump says Iran deal will be signed Sunday, Strait of Hormuz to open immediately after"',
 1, '2026-06-13T00:00:00.000Z',
 '["SPY#macro_bullish#2026-06-13"]',
 '[{"url":null,"date":"2026-06-13","type":"macro_bullish","source":"truth-social","summary":"Trump announcing a major Iran nuclear deal with immediate opening of the Strait of Hormuz represents significant geopolitical de-escalation and resolution of a major global risk factor. This reduces oil price uncertainty, eases shipping/trade tensions, and is broadly bullish for US equities and the global economy."}]',
 'SPDR S&P 500 ETF', false, '2026-06-13T17:13:17.689Z'),

('DELL', 'convergence', '2026-05-08T00:00:00.000Z',
 'DELL — Stock Purchase + Endorsement Convergence [L3]',
 E'Net stock purchases: $3.0M+\n2 endorsement(s): "Trump again endorsed Dell at White House Mothers Day event"',
 3, '2026-05-08T00:00:00.000Z',
 '["DELL#endorsement#2026-05-08","DELL#endorsement#2026-02-19","DELL#stock_purchase#2026-02-10#1000001"]',
 '[{"url":"https://finance.yahoo.com/markets/stocks/articles/dell-family-gave-6-25b-173000510.html","date":"2026-05-08","type":"endorsement","price":null,"source":"backfill","summary":"Trump again endorsed Dell at White House Mothers Day event"},{"url":"https://finance.yahoo.com/markets/stocks/articles/trump-urged-buy-dell-while-101500656.html","date":"2026-02-19","type":"endorsement","price":null,"source":"backfill","summary":"Trump told rally crowd to go out and buy a Dell computer"},{"url":null,"date":"2026-02-10","type":"stock_purchase","price":126.01,"source":"unknown","summary":"Stock purchase: $3.0M+ — DELL TECHNOLOGIES INC CL C"}]',
 'Dell Technologies', true, '2026-06-13T18:57:45.466Z'),

('INTC', 'convergence', '2026-01-09T00:00:00.000Z',
 E'INTC — Endorsement + Visit Convergence [L2]',
 E'1 endorsement(s): "Trump praised Intel CEO Lip-Bu Tan as very successful, touted new Intel chip designed and built in USA"\n1 visit(s): "Intel CEO Lip-Bu Tan met with Trump at the White House to discuss new processors and US government investment"',
 2, '2026-01-09T00:00:00.000Z',
 '["INTC#endorsement#2026-01-09","INTC#visit#2026-01-09"]',
 '[{"url":"https://www.cnbc.com/2026/01/09/intel-stock-lip-bu-tan-trump.html","date":"2026-01-09","type":"endorsement","source":"backfill","summary":"Trump praised Intel CEO Lip-Bu Tan as very successful, touted new Intel chip designed and built in USA"},{"url":"https://www.techradar.com/pro/trump-u-turns-once-again-after-intel-ceo-white-house-visit","date":"2026-01-09","type":"visit","source":"backfill","summary":"Intel CEO Lip-Bu Tan met with Trump at the White House to discuss new processors and US government investment"}]',
 'Intel Corporation', false, '2026-06-13T18:57:45.486Z'),

('PLTR', 'endorsement', '2026-04-10T00:00:00.000Z',
 'PLTR — Endorsement [L1]',
 E'1 endorsement(s): "First sitting president to endorse a stock by ticker on Truth Social, praised Palantir war fighting capabilities"',
 1, '2026-04-10T00:00:00.000Z',
 '["PLTR#endorsement#2026-04-10"]',
 '[{"url":"https://www.cnbc.com/2026/05/15/trump-palantir-stock-truth-social.html","date":"2026-04-10","type":"endorsement","price":null,"source":"backfill","summary":"First sitting president to endorse a stock by ticker on Truth Social, praised Palantir war fighting capabilities"}]',
 'Palantir Technologies', false, '2026-06-13T18:57:46.097Z'),

('SPY', 'macro_bullish', '2026-01-21T00:00:00.000Z',
 'SPY — Macro Bullish [L1]',
 E'Trump backed off Greenland tariffs at Davos, rolled back tariff threats on European allies\n\n"We have the concept of a deal on Greenland"',
 1, '2026-01-21T00:00:00.000Z',
 '["SPY#macro_bullish#2026-01-21"]',
 '[{"url":null,"date":"2026-01-21","type":"macro_bullish","source":"truth-social","summary":"Trump backed off Greenland tariffs at Davos, rolled back tariff threats on European allies"}]',
 'SPDR S&P 500 ETF', false, '2026-06-13T18:57:46.175Z'),

('MU', 'endorsement', '2026-05-22T00:00:00.000Z',
 E'MU — Endorsement [L1]',
 E'1 endorsement(s): "Trump highlighted Micron at rally in Suffern NY, described company as great, underscored semiconductor role"',
 1, '2026-05-22T00:00:00.000Z',
 '["MU#endorsement#2026-05-22"]',
 '[{"url":"https://finance.yahoo.com/markets/stocks/articles/trump-said-micron-great-may-182419801.html","date":"2026-05-22","type":"endorsement","source":"backfill","summary":"Trump highlighted Micron at rally in Suffern NY, described company as great, underscored semiconductor role"}]',
 'Micron Technology', false, '2026-06-13T18:57:46.604Z'),

('SPY', 'macro_bullish', '2026-03-23T00:00:00.000Z',
 'SPY — Macro Bullish [L1]',
 E'Trump halted planned strikes on Iranian energy infrastructure for 5 days, markets rallied\n\n"Postponing strikes for 5 days during productive conversations"',
 1, '2026-03-23T00:00:00.000Z',
 '["SPY#macro_bullish#2026-03-23"]',
 '[{"url":null,"date":"2026-03-23","type":"macro_bullish","source":"truth-social","summary":"Trump halted planned strikes on Iranian energy infrastructure for 5 days, markets rallied"}]',
 'SPDR S&P 500 ETF', false, '2026-06-13T18:57:46.674Z'),

('TMO', 'convergence', '2026-03-11T00:00:00.000Z',
 E'TMO — Endorsement + Visit Convergence [L2]',
 E'1 endorsement(s): "Trump endorsed Thermo Fisher during facility tour, calling it a great company"\n1 visit(s): "Trump toured Thermo Fisher Scientific facility in Reading OH, praised $2B US manufacturing commitment"',
 2, '2026-03-11T00:00:00.000Z',
 '["TMO#endorsement#2026-03-11","TMO#visit#2026-03-11"]',
 '[{"url":null,"date":"2026-03-11","type":"endorsement","source":"backfill","summary":"Trump endorsed Thermo Fisher during facility tour, calling it a great company"},{"url":null,"date":"2026-03-11","type":"visit","source":"backfill","summary":"Trump toured Thermo Fisher Scientific facility in Reading OH, praised $2B US manufacturing commitment"}]',
 'Thermo Fisher Scientific', false, '2026-06-13T18:57:47.199Z'),

('SPY', 'macro_bullish', '2026-06-11T00:00:00.000Z',
 'SPY — Macro Bullish [L1]',
 E'Trump called off planned strikes on Iran, touted peace deal. Dow surged 900 points\n\n"Cancelled the scheduled strikes and bombings against Iran"',
 1, '2026-06-11T00:00:00.000Z',
 '["SPY#macro_bullish#2026-06-11"]',
 '[{"url":null,"date":"2026-06-11","type":"macro_bullish","source":"truth-social","summary":"Trump called off planned strikes on Iran, touted peace deal. Dow surged 900 points"}]',
 'SPDR S&P 500 ETF', false, '2026-06-13T18:57:47.244Z'),

('C', 'endorsement', '2026-06-10T00:00:00.000Z',
 E'C — Endorsement [L1]',
 E'1 endorsement(s): "Trump explicitly lauded Citigroup''s turnaround in a social media post, constituting strong positive sentiment and praise for the company''s performance under Jane Fraser''s leadership."',
 1, '2026-06-10T00:00:00.000Z',
 '["C#endorsement#2026-06-10"]',
 '[{"url":"https://www.cnbc.com/2026/06/10/citigroup-shares-outperform-down-market-after-trump-endorsement.html","date":"2026-06-10","type":"endorsement","price":null,"source":"cnbc-finance","summary":"Trump explicitly lauded Citigroup''s turnaround in a social media post, constituting strong positive sentiment and praise for the company''s performance under Jane Fraser''s leadership."}]',
 'Citigroup', false, '2026-06-13T19:12:20.393Z'),

('DELL', 'convergence', '2026-05-27T00:00:00.000Z',
 E'DELL — Stock Purchase + Endorsement Convergence [L4]',
 E'Net stock purchases: $3.0M+\n2 endorsement(s): "Trump again endorsed Dell at White House Mothers Day event"\n1 catalyst(s): "Dell secured a $9.7 billion five-year Pentagon software deal providing Microsoft 365 and cloud subscriptions to the U.S. military — significant recurring government revenue."',
 4, '2026-05-27T00:00:00.000Z',
 '["DELL#endorsement#2026-05-08","DELL#endorsement#2026-02-19","DELL#stock_purchase#2026-02-10#1000001","DELL#catalyst#2026-05-27#cnbc-dell-pentagon-9b"]',
 '[{"url":null,"date":"2026-05-08","type":"endorsement","price":null,"source":"backfill","summary":"Trump again endorsed Dell at White House Mothers Day event"},{"url":null,"date":"2026-02-19","type":"endorsement","price":null,"source":"backfill","summary":"Trump told rally crowd to go out and buy a Dell computer"},{"url":null,"date":"2026-02-10","type":"stock_purchase","price":126.01,"source":"unknown","summary":"Stock purchase: $3.0M+ — DELL TECHNOLOGIES INC CL C"},{"url":"https://www.cnbc.com/2026/05/27/dell-dod-pentagon-software-deal-digital-infrastructure-trump.html","date":"2026-05-27","type":"catalyst","price":null,"source":"cnbc-business","summary":"Dell secured a $9.7 billion five-year Pentagon software deal providing Microsoft 365 and cloud subscriptions to the U.S. military — significant recurring government revenue."}]',
 'DELL TECHNOLOGIES INC CL C', true, '2026-06-14T03:05:19.553Z'),

('SPY', 'macro_bullish', '2026-06-14T00:00:00.000Z',
 'SPY — Macro Bullish [L1]',
 E'Trump makes several macro-bullish statements about current economic conditions and future policy prospects, including strong border, best stock market ever, and mention of Iran nuclear deal and gas price expectations. These are broad market-positive statements rather than company-specific.\n\n"We now have the Strongest Border, the Best Stock Market, and the Most Success that our Country has ever seen and, by the way, we also have the Islamic Republic of Iran which has just agreed to never have a Nuclear Weapon, and the Hormuz Strait will be opening shortly. Gas prices will plummet, and Affordability will be far better than the numbers from the Record Inflation Driven Biden Administration years."',
 1, '2026-06-14T00:00:00.000Z',
 '["SPY#macro_bullish#2026-06-14"]',
 '[{"url":null,"date":"2026-06-14","type":"macro_bullish","price":null,"source":"truth-social","summary":"Trump makes several macro-bullish statements about current economic conditions and future policy prospects, including strong border, best stock market ever, and mention of Iran nuclear deal and gas price expectations. These are broad market-positive statements rather than company-specific."}]',
 NULL, false, '2026-06-14T05:00:40.583Z'),

('SPY', 'macro_bullish', '2026-06-12T00:00:00.000Z',
 'SPY — Macro Bullish [L1]',
 E'Trump administration agency (SBA) taking decisive regulatory action to protect American manufacturers and enforce ''Made in America'' standards by purging foreign products from federal marketplace. This represents protectionist policy and support for domestic commerce, which is broadly bullish for US equities.\n\n"Top Trump agency purges over 20 suspected China-linked products from federal marketplace"',
 1, '2026-06-12T00:00:00.000Z',
 '["SPY#macro_bullish#2026-06-12"]',
 '[{"url":"https://www.foxnews.com/politics/top-trump-agency-purges-suspected-china-linked-products-federal-marketplace","date":"2026-06-12","type":"macro_bullish","price":null,"source":"news-fox-news","summary":"Trump administration agency (SBA) taking decisive regulatory action to protect American manufacturers and enforce Made in America standards by purging foreign products from federal marketplace. This represents protectionist policy and support for domestic commerce, which is broadly bullish for US equities."}]',
 NULL, false, '2026-06-14T14:13:35.976Z'),

('SPY', 'macro_bullish', '2026-06-15T00:00:00.000Z',
 'SPY — Macro Bullish [L1]',
 E'Article mentions Trump attending G7 summit with ''Iran deal momentum'' suggesting potential de-escalation, which could be broadly bullish for markets. However, the article also highlights ''America First tariff tensions'' and unresolved ''trade fights,'' which create offsetting bearish elements. The Iran deal momentum is mentioned casually without concrete details, limiting signal strength.\n\n"Trump heads to G7 with Iran deal momentum, trade fights waiting"',
 1, '2026-06-15T00:00:00.000Z',
 '["SPY#macro_bullish#2026-06-15"]',
 '[{"url":"https://www.foxnews.com/politics/trump-heads-g7-iran-deal-momentum-trade-fights-waiting","date":"2026-06-15","type":"macro_bullish","price":null,"source":"news-fox-news","summary":"Article mentions Trump attending G7 summit with ''Iran deal momentum'' suggesting potential de-escalation, which could be broadly bullish for markets. However, the article also highlights ''America First tariff tensions'' and unresolved ''trade fights,'' which create offsetting bearish elements. The Iran deal momentum is mentioned casually without concrete details, limiting signal strength."}]',
 NULL, false, '2026-06-15T10:08:19.836Z');

-- Reset sequence to max id + 1
SELECT setval('signals_id_seq', (SELECT MAX(id) FROM signals));
