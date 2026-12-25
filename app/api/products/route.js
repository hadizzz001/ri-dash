import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/** A number from a raw reply, which can come as {$numberInt: "3"}; NaN when there is none. */
const num = (v) => Number(typeof v === 'object' && v ? v.$numberInt ?? v.$numberLong ?? v.$numberDouble : v);

/**
 * A service added here goes last in its category on the website and on the
 * Services Menu page, not first: it takes its category's place (catOrder)
 * and the next place inside it (order); a new category goes after the
 * others. Raw, because those two fields aren't in the Prisma model.
 */
async function placeLast(id, cat) {
  try {
    const res = await prisma.$runCommandRaw({
      find: 'Product',
      filter: {},
      projection: { cat: 1, catOrder: 1, order: 1 },
      limit: 5000,
      batchSize: 5000,
    });
    const others = (res?.cursor?.firstBatch || []).filter((d) => (d._id?.$oid || String(d._id)) !== id);
    const numbers = (list) => list.map(num).filter(Number.isFinite);
    const same = others.filter((d) => d.cat === cat);
    const catOrders = numbers(same.map((d) => d.catOrder));
    const allCatOrders = numbers(others.map((d) => d.catOrder));
    const catOrder = catOrders.length ? Math.min(...catOrders) : (allCatOrders.length ? Math.max(...allCatOrders) : 0) + 1;
    const orders = numbers(same.map((d) => d.order));
    const order = orders.length ? Math.max(...orders) + 1 : 1;
    await prisma.$runCommandRaw({
      update: 'Product',
      updates: [{ q: { _id: { $oid: id } }, u: { $set: { catOrder, order } } }],
    });
  } catch (error) {
    // The service is saved either way; it then shows first until it is moved on the Services Menu page
    console.error('Could not place the new service last in its category:', error);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const {   
      title, 
price,
cat,
description
      } = body;

console.log("body are: ",body);



    const product = await prisma.product.create({
      data: {
        title,
        price,
cat,
        description: typeof description === 'string' ? description.trim() : undefined,

      },
    });

    await placeLast(product.id, cat);


    return new Response(JSON.stringify({ message: 'Product created successfully', product }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Error creating product:', error);
    return new Response(JSON.stringify({ error: 'Failed to create product' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

export async function GET(req) {
  try {
    const products = await prisma.product.findMany({
      
    });

    return new Response(JSON.stringify(products), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Error fetching products:', error);
    return new Response(JSON.stringify({ error: 'Failed to fetch products' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}


export async function DELETE(req) {
  try {
    const result = await prisma.product.deleteMany();

    return new Response(
      JSON.stringify({
        message: 'All products deleted successfully',
        deletedCount: result.count,
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    console.error('Error deleting products:', error);
    return new Response(
      JSON.stringify({ error: 'Failed to delete products' }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}

