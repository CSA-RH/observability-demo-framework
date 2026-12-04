# UBI 9 Python 3.12 from the public registry (no login: CI and any cluster can build it)
FROM registry.access.redhat.com/ubi9/python-312:9.9-1796314436@sha256:6a56afa30bbafbda620f5c72de6b74272fd55efe7a2790432f6f33c1bf214485

# Set the working directory
WORKDIR /app

# Copy the application files into the container
COPY . .
COPY requirements.txt .

# Install the required Python packages
RUN pip install --no-cache-dir -r requirements.txt

# Expose the port the app runs on
EXPOSE 8000

# Command to run the application
CMD ["uvicorn", "main:app", "--host", "0.0.0.0"]