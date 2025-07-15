require("dotenv").config();
const express = require("express");
const cors = require("cors");
const app = express();
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const stripe = require("stripe")(process.env.STRIPE_SK_KEY);

const admin = require("firebase-admin");
const decoded = Buffer.from(process.env.FB_ADMIN_KEY,"base64").toString('utf8')
const serviceAccount = JSON.parse(decoded);

const port = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

const uri = `mongodb+srv://${process.env.USER_DB}:${process.env.PASS_DB}@cluster0.cvlwqch.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});


admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

async function run() {
  try {
    const db = client.db("apartmentDB");
    const apartmentsCollection = db.collection("apartments");
    const agreementsCollection = db.collection("agreements");
    const usersCollection = db.collection("users");
    const announcementsCollection = db.collection("announcements");
    const paymentsCollection = db.collection("payments");
    const couponsCollection = db.collection("coupons");

    // middleware

    const verifyToken = async (req, res, next) => {
      const header = req.headers.authorization;
      if (!header) {
        return res.status(401).send({ message: "unauthorized access" });
      }

      const token = header.split(" ")[1];
      if (!token) {
        return res.status(401).send({ message: "unauthorized access" });
      }
      try {
        const decodedToken = await admin.auth().verifyIdToken(token);
        req.decoded = decodedToken;
        next();
      } catch {
        return res.status(403).send({ message: "forbidden access" });
      }
    };

    const emailVerify = async (req, res, next) => {
      const email = req.params.email;
      const decodeEmail = req.decoded.email;
      if (email !== decodeEmail) {
        return res.status(403).send({ message: "forbidden access" });
      }
      next();
    };

    const verifyAdmin = async (req, res, next) => {
      const email = req.decoded.email;
      const query = { email };
      const user = await usersCollection.findOne(query);
      if (!user || user?.role !== "admin") {
        return res.status(403).send({ message: "forbidden access" });
      }
      next();
    };
    const verifyMember = async (req, res, next) => {
      const email = req.decoded.email;
      const query = { email };
      const user = await usersCollection.findOne(query);
      if (!user || user?.role !== "member") {
        return res.status(403).send({ message: "forbidden access" });
      }
      next();
    };

    // payment api

    app.get(
      "/paymentHistory/:email",
      verifyToken,
      emailVerify,
      verifyMember,
      async (req, res) => {
        const email = req.params.email;
        const cursor = { customer_email: email };
        const result = await paymentsCollection.find(cursor).toArray();
        res.send(result);
      }
    );

    app.post("/payment", verifyToken, async (req, res) => {
      const payment = req.body;
      const result = await paymentsCollection.insertOne(payment);
      res.send(result);
    });

    app.post("/create-payment-intent", async (req, res) => {
      const amount = req.body.amount;
      console.log(amount);
      const rent = amount * 100;

      // stripe
      const { client_secret } = await stripe.paymentIntents.create({
        amount: rent,
        currency: "bdt",
      });
      res.send({ clientSecret: client_secret });
    });

    // user api
    app.get("/user-count", async (req, res) => {
      const count = await usersCollection.countDocuments({ role: "user" });
      res.send({ count });
    });
    app.get("/member-count", async (req, res) => {
      const count = await usersCollection.countDocuments({ role: "member" });
      res.send({ count });
    });

    app.get("/user/:email", verifyToken, async (req, res) => {
      const email = req.params.email;
      const query = { email };
      const result = await usersCollection.findOne(query);

      const agreements = await agreementsCollection.findOne({
        customer_email: email,
      });

      for (const agr in agreements) {
        (result.accept_date = agreements?.accept_date),
          (result.floor_no = agreements?.floor_no),
          (result.block_name = agreements?.block_name),
          (result.apartment_no = agreements?.apartment_no);
      }
      res.send(result);
    });

    app.get("/members", verifyToken, verifyAdmin, async (req, res) => {
      const result = await usersCollection.find({ role: "member" }).toArray();
      res.send(result);
    });

    app.post("/users-add", async (req, res) => {
      const newUser = req.body;
      const query = { email: newUser?.email };
      newUser.role = "user";
      newUser.created_at = new Date().toISOString();
      newUser.last_logged_In = new Date().toISOString();

      const existingUser = await usersCollection.findOne(query);
      if (existingUser) {
        const updateDoc = {
          $set: {
            last_logged_In: new Date().toISOString(),
          },
        };
        const result = await usersCollection.updateOne(query, updateDoc);
        return res.send({
          result: result,
          message: "already exits this user",
        });
      }
      const result = await usersCollection.insertOne(newUser);
      res.send(result);
    });

    app.patch("/updateRole/:email", async (req, res) => {
      const email = req.params.email;
      const query = { email };
      const updateDoc = {
        $set: {
          role: "user",
        },
      };
      const result = await usersCollection.updateOne(query, updateDoc);
      res.send(result);
    });

    // apartment api
    app.get("/apartments", async (req, res) => {
      const page = parseInt(req.query.page);
      const size = parseInt(req.query.size);

      const result = await apartmentsCollection
        .find()
        .skip(page * size)
        .limit(size)
        .toArray();
      res.send(result);
    });

    app.get("/apartment-count", async (req, res) => {
      const count = await apartmentsCollection.estimatedDocumentCount();
      res.send({ count });
    });

    // agreement api

    app.get("/agreement-count", async (req, res) => {
      const count = await agreementsCollection.estimatedDocumentCount();
      res.send({ count });
    });

    app.get(
      "/agreementByEmail/:email",
      verifyToken,
      emailVerify,
      verifyMember,
      async (req, res) => {
        const email = req.params.email;
        const query = { customer_email: email };
        const result = await agreementsCollection.findOne(query);
        res.send(result);
      }
    );

    app.get(
      "/agreementByStatus",
      verifyToken,
      verifyAdmin,
      async (req, res) => {
        const result = await agreementsCollection
          .find({ status: "pending" })
          .toArray();
        res.send(result);
      }
    );

    app.post("/agreement-add", async (req, res) => {
      const newAgreement = req.body;
      const apartmentId = req.body.apartmentId;
      const { customer_email } = req.body;

      const existingAgreement = await agreementsCollection.findOne({
        customer_email,
      });
      if (existingAgreement) {
        return res.status(200).send({
          message: "Your are already requested a agreement",
          status: 200,
        });
      }

      const filter = { _id: new ObjectId(apartmentId) };
      const updateDoc = {
        $set: {
          status: "requested",
        },
      };
      const options = { upsert: true };
      const addStatus = await apartmentsCollection.updateOne(
        filter,
        updateDoc,
        options
      );
      const result = await agreementsCollection.insertOne(newAgreement);
      res.status(201).send({ result, addStatus });
    });

    app.patch("/accept/:id", async (req, res) => {
      const id = req.params.id;
      const email = req.body.email;
      if (email) {
        const updateDoc = {
          $set: {
            role: "member",
          },
        };

        await usersCollection.updateOne({ email }, updateDoc);
      }
      const query = { _id: new ObjectId(id) };
      const updateDoc = {
        $set: {
          status: "accept",
          accept_date: new Date().toISOString(),
        },
      };
      const options = { upsert: true };
      const result = await agreementsCollection.updateOne(
        query,
        updateDoc,
        options
      );
      res.send(result);
    });
    app.patch("/reject/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const updateDoc = {
        $set: {
          status: "reject",
        },
      };
      const result = await agreementsCollection.updateOne(query, updateDoc);
      res.send(result);
    });

    // announcement api
    app.get("/announcements", async (req, res) => {
      const result = await announcementsCollection.find().toArray();
      res.send(result);
    });
    app.post("/announcement", async (req, res) => {
      const newAnnouncement = req.body;
      const result = await announcementsCollection.insertOne(newAnnouncement);
      res.send(result);
    });

    // coupons api
    app.get("/coupons", async (req, res) => {
      const result = await couponsCollection.find().toArray();
      res.send(result);
    });

    app.get("/coupon-code", async (req, res) => {
      const code = req.query.code;
      const query = { code };

      const result = await couponsCollection.findOne(query);

      if (!result) {
        return res.send({ message: "not fount this code" });
      }

      res.send(result);
    });

    app.post("/add-coupon", async (req, res) => {
      const newCoupon = req.body;
      const result = await couponsCollection.insertOne(newCoupon);
      res.send(result);
    });

    app.delete("/coupon-delete/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await couponsCollection.deleteOne(query);
      res.send(result);
    });

    // Send a ping to confirm a successful connection
    // await client.db("admin").command({ ping: 1 });
    // console.log(
    //   "Pinged your deployment. You successfully connected to MongoDB!"
    // );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

// Root route
app.get("/", (req, res) => {
  res.send("Apartment server is running 🚀");
});

// Start server
app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});
