import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import mysql from 'mysql2/promise';
import { registerWrongReview } from './wrong-review.js';
import { registerReviewSchedules } from './review-schedules.js';

// Opt in only on a local MySQL instance. All tables are connection-local.
test(
  'review routes return mixed mobile and practice answers without double decoding',
  {
    skip: process.env.RUN_LOCAL_REVIEW_MYSQL !== '1',
  },
  async (t) => {
    const env = process.env;
    assert.ok(['localhost', '127.0.0.1', '::1'].includes(env.MYSQL_HOST));
    const db = await mysql.createConnection({
      host: env.MYSQL_HOST,
      user: env.MYSQL_USER,
      password: env.MYSQL_PASSWORD,
      database: env.MYSQL_DATABASE,
    });
    t.after(() => db.end());
    for (const table of [
      'courses(id INT,user_id INT,title TEXT)',
      'course_chapters(id INT,title TEXT)',
      'chapter_practices(id INT,course_id INT,chapter_id INT)',
      'practice_questions(id INT,practice_id INT,question_type TEXT,question_text TEXT,options_json JSON,answer_text TEXT,analysis_text TEXT)',
      'wrong_questions(id INT,question_id INT,wrong_count INT,mastered BOOLEAN,updated_at TIMESTAMP,last_answer JSON)',
      'review_schedules(id INT,user_id INT,source_id INT,wrong_question_id INT,review_date DATE,title TEXT,course_title TEXT,chapter_title TEXT,status TEXT,version INT,answer_json JSON,correct BOOLEAN,completed_at DATETIME,question_snapshot JSON)',
    ])
      await db.query('CREATE TEMPORARY TABLE ' + table);
    await db.query(
      "INSERT INTO courses VALUES (1,7,'普通'),(2,7,'拍照与问答题目'),(3,8,'其他账号')",
    );
    await db.query("INSERT INTO course_chapters VALUES (1,'章'),(2,'我的题目'),(3,'其他')");
    await db.query('INSERT INTO chapter_practices VALUES (1,1,1),(2,2,2),(3,3,3)');
    const answers = [['B'], '', '拐点在原点', '001', 'true', '[1]', '另一个账号'];
    for (const [index, answer] of answers.entries()) {
      const id = index + 1;
      const course = id === answers.length ? 3 : id === 1 ? 1 : 2;
      await db.execute("INSERT INTO practice_questions VALUES (?,?,?,'题',?,'A','解')", [
        id,
        course,
        id === 1 ? '单选题' : '简答题',
        id === 1 ? '["A","B"]' : '[]',
      ]);
      await db.execute("INSERT INTO wrong_questions VALUES (?,?,1,0,'2026-01-01',?)", [
        id,
        id,
        JSON.stringify(answer),
      ]);
      await db.execute(
        "INSERT INTO review_schedules VALUES (?,?,?,?,'2026-01-01','题','课','章','completed',1,?,0,NULL,NULL)",
        [id, course === 3 ? 8 : 7, id, id, JSON.stringify(answer)],
      );
    }
    const app = express();
    const auth = (req, res, next) => {
      req.user = { sub: 7 };
      next();
    };
    const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
    registerWrongReview(app, db, auth, wrap);
    registerReviewSchedules(app, db, auth, wrap);
    const server = app.listen(0, '127.0.0.1');
    t.after(() => server.close());
    await once(server, 'listening');
    const get = async (path) => {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path);
      assert.equal(response.status, 200, path);
      return response.json();
    };
    const { questions } = await get('wrong-questions');
    assert.deepEqual(
      questions.map((q) => q.last_answer),
      answers.slice(0, -1).reverse(),
    );
    assert.deepEqual(questions.at(-1).options, ['A', 'B']);
    const { tasks } = await get('review-schedules');
    assert.deepEqual(
      tasks.map((t) => t.answer),
      answers.slice(0, -1),
    );
    assert.equal((await get('review-schedules/2')).question.last_answer, '');
  },
);
