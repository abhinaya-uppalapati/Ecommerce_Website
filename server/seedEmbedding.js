require("dotenv").config();
const { GoogleGenAI } = require("@google/genai");
const { Pinecone } = require("@pinecone-database/pinecone");
const { MongoClient } = require("mongodb");

const geminiApiKey = process.env.GEMINI_API_KEY;
const pineconeApiKey = process.env.PINECONE_API_KEY;
const pineconeIndex = process.env.PINECONE_INDEX;
const mongoUri = process.env.MONGO_URI;

if (!geminiApiKey) throw new Error("CRITICAL ERROR: GEMINI_API_KEY is missing");
if (!pineconeApiKey) throw new Error("CRITICAL ERROR: PINECONE_API_KEY is missing");
if (!pineconeIndex) throw new Error("CRITICAL ERROR: PINECONE_INDEX is missing");
if (!mongoUri) throw new Error("CRITICAL ERROR: MONGO_URI is missing");

async function main() {
    try {
        const ai = new GoogleGenAI({ apiKey: geminiApiKey });
        const pinecone = new Pinecone({ apiKey: pineconeApiKey });
        const index = pinecone.index(pineconeIndex);

        // Connect to MongoDB
        const client = new MongoClient(mongoUri);
        await client.connect();
        console.log("Connected to MongoDB");

        const db = client.db("shopmate");
        const products = await db.collection("products").find({}).toArray();

        if (!products.length) {
            console.log("No products found in DB.");
            return;
        }

        const vectors = [];

        for (const product of products) {
            if (!product.name || !product.description) continue;

            const response = await ai.models.embedContent({
                model: "gemini-embedding-001",
                contents: [
                    {
                        role: "user",
                        parts: [{ text: `Product: ${product.name}. Description: ${product.description}` }]
                    }
                ]
            });

            const embedding = response.embeddings?.[0]?.values;
            if (!embedding) {
                console.warn("No embedding generated for:", product.name);
                continue;
            }

            console.log("Created embedding for:", product.name);

            vectors.push({
                id: product._id.toString(),
                values: embedding,
                metadata: {
                    name: product.name,
                    description: product.description,
                    category: product.category || "",
                    price: product.price || 0
                }
            });
        }

        console.log("Total vectors generated:", vectors.length);

        if (vectors.length > 0) {
            await index.upsert(vectors);
            console.log("Successfully uploaded embeddings to Pinecone");
        } else {
            console.log("No valid vectors to upload.");
        }

        await client.close();
        console.log("MongoDB connection closed");
    } catch (error) {
        console.error("❌ Error in embedding pipeline:", error.message);
    }
}

main();
