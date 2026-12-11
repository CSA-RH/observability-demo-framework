# UBI 9 Python 3.12 from the public registry (no login: CI and any cluster can build it)
FROM registry.access.redhat.com/ubi9/python-312:1796923332@sha256:60c08b3414305643792fcd0eecec0060483782c382e5fff67ebdd032a55b03cb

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