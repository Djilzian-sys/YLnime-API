const { getAdminFirestore } = require("./firebaseAdmin");

function reportAdminError(error, operation, collection) {
  const code = String(error.code || "unknown");
  console.error("[Firestore Admin]", JSON.stringify({ operation, collection, code, message: error.message }));
  if (code === "permission-denied" || code === "7") {
    const result = new Error("Service account Firebase belum memiliki izin Cloud Datastore User pada project/database.");
    result.status = 503;
    return result;
  }
  return error;
}

function collectionRef(uid, collection) {
  return getAdminFirestore().collection("users").doc(uid).collection(collection);
}

async function listUserCollection(uid, collection) {
  try {
    const snapshot = await collectionRef(uid, collection).get();
    return snapshot.docs
      .map((doc) => ({ ...doc.data(), id: doc.id }))
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
  } catch (error) { throw reportAdminError(error, "list", collection); }
}

async function putUserDocument(uid, collection, id, data) {
  try {
    await collectionRef(uid, collection).doc(id).set(data);
    return { ...data, id };
  } catch (error) { throw reportAdminError(error, "set", collection); }
}

async function deleteUserDocument(uid, collection, id) {
  try {
    await collectionRef(uid, collection).doc(id).delete();
  } catch (error) { throw reportAdminError(error, "delete", collection); }
}

module.exports = { listUserCollection, putUserDocument, deleteUserDocument };
