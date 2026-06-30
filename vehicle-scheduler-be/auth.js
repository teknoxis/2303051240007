const axios = require('axios');

const BASE_URL = 'http://4.224.186.213/evaluation-service';

let cachedToken = null;
let tokenExpiry = 0;

async function getAuthToken() {
    const now = Math.floor(Date.now() / 1000);
    if (cachedToken && tokenExpiry > now + 30) {
        return cachedToken;
    }

    try {
        const { data } = await axios.post(`${BASE_URL}/auth`, {
            companyName: "Afford Medical Technologies Private Limited",
            clientID: "154a7247-ba07-43e5-a380-52f87d00479b",
            clientSecret: "pPVejhqdpeMxWyzs",
            name: "abhijeet kumar",
            email: "recaproy@gmail.com",
            rollNo: "2303051240007",
            accessCode: "cJqaEB"
        });

        cachedToken = data.access_token;
        tokenExpiry = data.expires_in || (now + 900);
        return cachedToken;
    } catch (error) {
        console.error("Failed to fetch auth token:", error.message);
        throw error;
    }
}

module.exports = {
    getAuthToken,
    BASE_URL
};
