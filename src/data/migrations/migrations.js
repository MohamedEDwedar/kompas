// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/quick-sqlite/expo

import journal from './meta/_journal.json';
import m0000 from './0000_exotic_chat.sql';
import m0001 from './0001_wakeful_mariko_yashida.sql';
import m0002 from './0002_lyrical_moonstone.sql';
import m0003 from './0003_long_shaman.sql';
import m0004 from './0004_sweet_silver_samurai.sql';
import m0005 from './0005_high_banshee.sql';

  export default {
    journal,
    migrations: {
      m0000,
m0001,
m0002,
m0003,
m0004,
m0005
    }
  }
  