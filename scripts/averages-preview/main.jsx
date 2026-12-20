/** ?columns=2|3 &tests=1|0 &grade=1|0 &avatars=1|0 &portrait=1 &n=24 &acts=1 (top 3 + improved on). Sample names only. */
import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../src/screen/design/fonts.js';
import DesignRoot from '../../src/screen/design/DesignRoot.jsx';
import AveragesSlide from '../../src/screen/components/slides/AveragesSlide.jsx';

const q = new URLSearchParams(location.search);
const on = (k, d) => (q.get(k) ?? d) === '1';
const NAMES = ['Menachem Mendel Schneerson-Goldberg', 'Yosef Yitzchak Rabinowitz', 'Moshe Katz', 'Dovid Levy', 'Shmuel Aryeh Leib Weinberger', 'Yossi Berg', 'Avrohom Chaim', 'Eliyahu Binyamin Feldheim-Rosenberg', 'Zev Wolf', 'Mordechai Tzvi Hirsch', 'Chaim Yehuda', 'Shlomo Zalman Auerbach', 'Naftali Herz', 'Yaakov Dov', 'Meir Shapiro', 'Reuven Ben-Zion', 'Shimon Gedaliah Hakohen', 'Levi Yitzchok', 'Aharon Leib Steinman', 'Tuvia Boruch', 'Efraim Fishel', 'Gavriel Yom Tov', 'Pinchas Elimelech', 'Yehoshua Heschel'];
const n = Number(q.get('n') || 24);
const students = NAMES.slice(0, n).map((name, i) => ({ id: `s${i}`, name, grade: i % 2 ? '9th' : '10th', track: i % 2 ? 'Gemara' : 'Chumash', scores: [95 - i, 94 - i, 96 - i, 90 - i], avg: 95 - i }));
const settings = { columns: Number(q.get('columns') || 2), showTests: on('tests', '1'), showGrade: on('grade', '1'), showAvatars: on('avatars', '0'), rowsPerColumn: Number(q.get('rows') || 10), showTop3: on('acts', '0'), showImproved: on('acts', '0'), minAverage: 0, seconds: 3600 };
const portrait = on('portrait', '0');
ReactDOM.createRoot(document.getElementById('root')).render(
  <DesignRoot settings={{ theme: 'dark', motion: 'minimal' }} style={{ position: 'absolute', inset: 0 }}>
    <AveragesSlide data={{ settings, students }} portrait={portrait} slide={{ duration: 60 }} />
  </DesignRoot>);
