# Put other half on Vercel

## 1. Import the repo

1. Go to https://vercel.com/new and sign in with GitHub.
2. Pick the `other-half` repository and click **Deploy**. Leave the build settings alone.

The page will load, but it cannot save strips until step 2 is done.

## 2. Add storage

1. In the project, open **Storage**, choose **Create Storage**, then **Blob**.
2. Set access to **Private**. This cannot be changed later, and the app needs private.
3. Tick **Add a read-write token env var to this connection**.
4. Click **Create**.

## 3. Redeploy

Open **Deployments**, open the menu on the latest one and choose **Redeploy**. The app only sees the new storage after this.

Open your `https://….vercel.app` address, allow the camera and take a test strip.

## If something goes wrong

- **"Storage is not set up yet":** step 2 or 3 was missed.
- **"Something went wrong on the server":** open **Logs** in the Vercel project to see why.
- **Camera will not open:** open the link in Safari or Chrome, not inside Instagram or another app's browser.

## Limits

- Songs must be under 2 MB, because Vercel caps each upload at 4.5 MB.
- The free Hobby plan includes a monthly Blob allowance. If you go over it, storage pauses instead of charging you. See https://vercel.com/docs/vercel-blob/usage-and-pricing.
- Anyone who finds your address can make strips, and anyone with a strip's link can see its photos.
- Strips stop opening after 30 days. Their files are deleted the next time someone makes a strip.

Later pushes to GitHub redeploy on their own.
