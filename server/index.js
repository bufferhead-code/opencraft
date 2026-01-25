import Fastify from 'fastify'
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { fileURLToPath } from "url";
import path from "path";
import cors from '@fastify/cors'
import { OpenAI } from 'openai';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const openai = new OpenAI({
    baseURL: process.env.LLM_ENDPOINT || 'http://localhost:11434/v1',
    apiKey: process.env.LLM_API_KEY || 'ollama',
});

let db;

async function initializeDatabase() {
    db = await open({
        filename: path.join(__dirname, 'cache.db'),
        driver: sqlite3.Database
    });
    await db.exec(`
        CREATE TABLE IF NOT EXISTS word_cache (
            id INTEGER PRIMARY KEY,
            first_word TEXT,
            second_word TEXT,
            result TEXT,
            emoji TEXT
        )
    `);
}

initializeDatabase();

const fastify = Fastify({
    logger: true,
    requestTimeout: 60 * 1000
})
await fastify.register(cors, {
    // put your options here
})

async function craftNewWordFromCache(firstWord, secondWord) {
    let cachedResult = await db.get('SELECT result, emoji FROM word_cache WHERE first_word = ? AND second_word = ?', [firstWord, secondWord]);

    if (cachedResult) {
        return cachedResult;
    }

    cachedResult = await db.get('SELECT result, emoji FROM word_cache WHERE first_word = ? AND second_word = ?', [secondWord, firstWord]);

    return cachedResult;
}

async function cacheNewWord(firstWord, secondWord, result, emoji) {
    await db.run('INSERT INTO word_cache (first_word, second_word, result, emoji) VALUES (?, ?, ?, ?)', [firstWord, secondWord, result, emoji]);
}

async function craftNewWord(firstWord, secondWord) {
    const cachedResult = await craftNewWordFromCache(firstWord, secondWord);
    if (cachedResult) {
        return cachedResult;
    }

    console.log(firstWord, secondWord);
    
    const result = await generateWord(firstWord, secondWord);

    if (result.result) {
        await cacheNewWord(firstWord, secondWord, result.result, result.emoji);
    }

    return result;
}

async function generateWord(firstWord, secondWord) {
    const systemPrompt =
        'You are a helpful assistant that helps people to craft new things by combining two words into a new word. ' +
        'The most important rules that you have to follow with every single answer that you are not allowed to use the words ' + firstWord + " and " + secondWord + ' as part of your answer and that you are only allowed to answer with one thing. ' +
        'DO NOT INCLUDE THE WORDS ' + firstWord + " and " + secondWord + ' as part of the answer!!!!! The words ' + firstWord + " and " + secondWord + ' may NOT be part of the answer. ' +
        'No sentences, no phrases, no multiple words, no punctuation, no special characters, no numbers, no emojis, no URLs, no code, no commands, no programming' +
        'The answer has to be a noun. ' +
        'The order of the both words does not matter, both are equally important. ' +
        'The answer has to be related to both words and the context of the words. ' +
        'The answer can either be a combination of the words or the role of one word in relation to the other. ' +
        'Answers can be things, materials, people, companies, animals, occupations, food, places, objects, emotions, events, concepts, natural phenomena, body parts, vehicles, sports, clothing, furniture, technology, buildings, technology, instruments, beverages, plants, academic subjects and everything else you can think of that is a noun. ' +
        'Reply with JSON in the format: {"answer": "result"}'

    const emojiSystemPrompt = 'Reply with one emoji for the given word. Use the UTF-8 encoding. Reply with JSON in the format: {"answer": "emoji"}';
    const answerPrompt = 'Reply with the result of what would happen if you combine ' + firstWord + " and " + secondWord + '. The answer has to be related to both words and the context of the words and may not contain the words themselves. '

    try {
        const response = await openai.chat.completions.create({
            model: process.env.LLM_MODEL || 'llama3',
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: answerPrompt }
            ],
            response_format: { type: 'json_object' }
        });

        const resultJson = JSON.parse(response.choices[0].message.content);
        const craftedWord = resultJson.answer;

        const emojiResponse = await openai.chat.completions.create({
            model: process.env.LLM_MODEL || 'llama3',
            messages: [
                { role: 'system', content: emojiSystemPrompt },
                { role: 'user', content: craftedWord }
            ],
            response_format: { type: 'json_object' }
        });

        const emojiJson = JSON.parse(emojiResponse.choices[0].message.content);
        const emoji = emojiJson.answer;

        if (craftedWord.toLowerCase().trim().split(' ').length > 3 ||
            (craftedWord.toLowerCase().includes(firstWord.toLowerCase()) &&
                craftedWord.toLowerCase().includes(secondWord.toLowerCase()) &&
                craftedWord.length < (firstWord.length + secondWord.length + 2))
        ) {
            return { result: '', emoji: '' }
        }

        return { result: capitalizeFirstLetter(craftedWord), emoji: emoji }
    } catch (error) {
        console.error('Error generating word:', error);
        return { result: '', emoji: '' };
    }
}

function capitalizeFirstLetter(string) {
    return string.charAt(0).toUpperCase() + string.slice(1);
}


fastify.route({
    method: 'GET',
    url: '/',
    schema: {
        // the response needs to be an object with an `hello` property of type 'string'
        response: {
            200: {
                type: 'object',
                properties: {
                    'Water + Fire': { type: 'object', properties: { result: { type: 'string' }, emoji: { type: 'string' } } },
                    'Water + Earth': { type: 'object', properties: { result: { type: 'string' }, emoji: { type: 'string' } } },
                    'Fire + Earth': { type: 'object', properties: { result: { type: 'string' }, emoji: { type: 'string' } } },
                    'Water + Air': { type: 'object', properties: { result: { type: 'string' }, emoji: { type: 'string' } } },
                    'Earth + Air': { type: 'object', properties: { result: { type: 'string' }, emoji: { type: 'string' } } },
                    'Fire + Air': { type: 'object', properties: { result: { type: 'string' }, emoji: { type: 'string' } } }
                }
            }
        },
    },
    // this function is executed for every request before the handler is executed
    preHandler: async (request, reply) => {
        // E.g. check authentication
    },
    handler: async (request, reply) => {
        reply.type('application/json').code(200)

        return {
            'Water + Fire': (await craftNewWord('Water', 'Fire')),
            'Water + Earth': (await craftNewWord('Water', 'Earth')),
            'Fire + Earth': (await craftNewWord('Fire', 'Earth')),
            'Water + Air': (await craftNewWord('Water', 'Air')),
            'Earth + Air': (await craftNewWord('Earth', 'Air')),
            'Fire + Air': (await craftNewWord('Fire', 'Air'))
        }
    }
})

fastify.route({
    method: 'POST',
    url: '/',
    schema: {
        // the response needs to be an object with an `hello` property of type 'string'
        response: {
            200: {
                type: 'object',
                properties: {
                    result: { type: 'string' },
                    emoji: { type: 'string' }
                }
            }
        }
    },
    // this function is executed for every request before the handler is executed
    preHandler: async (request, reply) => {
        // E.g. check authentication
    },
    handler: async (request, reply) => {

        if (!request?.body?.first || !request?.body?.second) {
            return;
        }

        const firstWord = capitalizeFirstLetter(request.body.first.trim().toLowerCase());
        const secondWord = capitalizeFirstLetter(request.body.second.trim().toLowerCase());
        reply.type('application/json').code(200)

        return await craftNewWord(firstWord, secondWord)
    }
})

try {
    await fastify.listen({ port: 3000, host: '0.0.0.0' })
} catch (err) {
    fastify.log.error(err)
    process.exit(1)
}
