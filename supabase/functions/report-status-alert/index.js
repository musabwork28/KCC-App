Deno.serve(async (req) => {
  try {
    const payload = await req.json();
    const record = payload && payload.record;
    const oldRecord = payload && payload.old_record;

    // Sirf tab alert jab status waqai change ho
    if (!record || !record.status || record.status === (oldRecord && oldRecord.status)) {
      return new Response(JSON.stringify({ skipped: true }), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      });
    }

    const trackingCode = record.tracking_code || "N/A";
    const area = record.area || "Karachi";
    const crewPart = record.crew_note ? ` Crew: ${record.crew_note}` : "";
    const message = `KCC Update: Report ${trackingCode} (${area}) is now "${record.status}".${crewPart}`;

    console.log("STATUS ALERT:", message);

    return new Response(JSON.stringify({ sent: true, message }), {
      headers: { "Content-Type": "application/json" },
      status: 200,
    });
  } catch (err) {
    const errorMessage = err && err.message ? err.message : "Unknown error";
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { "Content-Type": "application/json" },
      status: 500,
    });
  }
});