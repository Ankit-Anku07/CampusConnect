/**
 * Campus admin CLI.
 *
 *   node scripts/campus.js create --name "Demo University" --domain demo.edu [--domain cs.demo.edu]
 *                                 [--admin dean@demo.edu] [--open] [--plan standard] [--seats 500]
 *   node scripts/campus.js list
 *   node scripts/campus.js migrate --slug demo-university
 *        Moves every user/project that has no campus yet (data from before
 *        multi-campus support) into the given campus.
 */
import "dotenv/config";
import mongoose from "mongoose";
import Campus from "../models/Campus.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import { isValidDomain, normalizeDomain, slugify } from "../services/campus.js";

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      out._.push(a);
      continue;
    }
    const key = a.slice(2);
    const next = argv[i + 1];
    const value = next && !next.startsWith("--") ? (i++, next) : true;
    if (out[key] === undefined) out[key] = value;
    else out[key] = [].concat(out[key], value);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(process.env.MONGODB_URI);

  if (cmd === "create") {
    if (!args.name) throw new Error("--name is required");
    const domains = [].concat(args.domain || []).map(normalizeDomain);
    const bad = domains.find((d) => !isValidDomain(d));
    if (bad) throw new Error(`Invalid domain: ${bad}`);
    if (!domains.length && !args.open) throw new Error("Give at least one --domain (or --open)");

    let slug = slugify(args.slug || args.name);
    for (let i = 2; await Campus.exists({ slug }); i++) slug = `${slugify(args.name)}-${i}`;

    const campus = await Campus.create({
      name: args.name,
      slug,
      emailDomains: domains,
      openEnrollment: Boolean(args.open),
      plan: ["trial", "standard", "premium"].includes(args.plan) ? args.plan : "trial",
      seatLimit: parseInt(args.seats, 10) || 0,
      pendingAdminEmails: [].concat(args.admin || []).map((e) => String(e).toLowerCase()),
    });

    // Promote admins who already signed up
    for (const email of campus.pendingAdminEmails) {
      const u = await User.findOne({ email: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
      if (u) {
        u.campusId = campus._id;
        u.role = "campus_admin";
        await u.save();
        await Campus.updateOne({ _id: campus._id }, { $pull: { pendingAdminEmails: email } });
        console.log(`  promoted existing user ${email} to campus admin`);
      }
    }
    console.log(`✅ Created campus "${campus.name}" (slug: ${campus.slug}, domains: ${domains.join(", ") || "open"})`);
  } else if (cmd === "list") {
    const campuses = await Campus.find().lean();
    for (const c of campuses) {
      const users = await User.countDocuments({ campusId: c._id });
      console.log(`${c.slug.padEnd(28)} ${c.name.padEnd(32)} users=${users} plan=${c.plan} domains=${c.emailDomains.join(",")}${c.openEnrollment ? " (open)" : ""}`);
    }
    if (!campuses.length) console.log("No campuses yet. Create one with: node scripts/campus.js create --name ... --domain ...");
  } else if (cmd === "migrate") {
    const campus = await Campus.findOne({ slug: args.slug });
    if (!campus) throw new Error(`No campus with slug "${args.slug}"`);
    const users = await User.updateMany({ campusId: null }, { campusId: campus._id });
    const projects = await Project.updateMany(
      { $or: [{ campusId: null }, { campusId: { $exists: false } }] },
      { campusId: campus._id, approvalStatus: "approved" }
    );
    console.log(`✅ Moved ${users.modifiedCount} users and ${projects.modifiedCount} projects into "${campus.name}"`);
  } else {
    console.log("Usage: node scripts/campus.js <create|list|migrate> [options]  (see header of this file)");
  }
}

main()
  .catch((err) => {
    console.error("❌", err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
